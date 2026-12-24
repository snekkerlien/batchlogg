import { randomUUID } from "node:crypto";
import type { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

export const LABEL_DESIGN_BUCKET = "batch-label-designs";
export const MAX_LABEL_DESIGN_SIZE = 10 * 1024 * 1024;

const FILE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["application/pdf", "pdf"],
]);

export type LabelDesignRecord = {
  object_path: string;
  file_name: string;
  content_type: string;
  created_at: string;
};

export type LabelDesignResponse = {
  fileName: string;
  contentType: string;
  createdAt: string;
  url: string;
};

export function labelDesignExtension(contentType: string) {
  return FILE_TYPES.get(contentType);
}

export function isValidLabelDesignFileSignature(contentType: string, header: Uint8Array) {
  if (contentType === "image/jpeg") {
    return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  }
  if (contentType === "image/png") {
    return (
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    );
  }
  if (contentType === "image/webp") {
    return (
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50
    );
  }
  return (
    contentType === "application/pdf" &&
    header[0] === 0x25 &&
    header[1] === 0x50 &&
    header[2] === 0x44 &&
    header[3] === 0x46 &&
    header[4] === 0x2d
  );
}

export function sanitizeLabelFileName(fileName: string, extension: string) {
  return fileName.replace(/[\\/\0-\x1f\x7f]/g, "_").slice(0, 255) ||
    `label-design.${extension}`;
}

export async function ensurePrivateLabelDesignBucket(serviceRole: ServiceRole) {
  const options = {
    public: false,
    fileSizeLimit: MAX_LABEL_DESIGN_SIZE,
    allowedMimeTypes: [...FILE_TYPES.keys()],
  };
  const { error } = await serviceRole.storage.createBucket(LABEL_DESIGN_BUCKET, options);
  if (!error) return;

  const { data: buckets, error: listError } = await serviceRole.storage.listBuckets();
  if (listError || !buckets?.some((bucket) => bucket.name === LABEL_DESIGN_BUCKET)) {
    console.error("Could not create private label design bucket", error, listError);
    throw new Error("Label design storage is unavailable");
  }

  const { error: updateError } = await serviceRole.storage.updateBucket(
    LABEL_DESIGN_BUCKET,
    options
  );
  if (updateError) {
    console.error("Could not configure private label design bucket", updateError);
    throw new Error("Label design storage is unavailable");
  }
}

export async function getLabelDesignWithUrl(
  serviceRole: ServiceRole,
  label: LabelDesignRecord | null
): Promise<LabelDesignResponse | null> {
  if (!label) return null;
  const { data, error } = await serviceRole.storage
    .from(LABEL_DESIGN_BUCKET)
    .createSignedUrl(label.object_path, 3600);
  if (error || !data?.signedUrl) {
    console.error("Could not create signed URL for label design", error);
    throw new Error("Could not load label design");
  }
  return {
    fileName: label.file_name,
    contentType: label.content_type,
    createdAt: label.created_at,
    url: data.signedUrl,
  };
}

type LabelOwner = "batch" | "recipe";

/** The label files of batches or recipes that are about to be deleted. */
export async function findLabelFiles(serviceRole: ServiceRole, owner: LabelOwner, ids: string[]) {
  if (ids.length === 0) return [];
  const { data, error } = await serviceRole
    .from(`${owner}_label_designs`)
    .select("object_path")
    .in(`${owner}_id`, ids);
  if (error) console.error("Could not find the label files to delete", error);
  return (data ?? []).map((label) => label.object_path as string);
}

/**
 * Call after deleting the batches or recipes. Files of those that were not deleted after all are kept.
 * The rest is already gone, so a failure is only logged.
 */
export async function removeDeletedLabelFiles(
  serviceRole: ServiceRole,
  owner: LabelOwner,
  paths: string[]
) {
  if (paths.length === 0) return;
  const { data: kept, error: keptError } = await serviceRole
    .from(`${owner}_label_designs`)
    .select("object_path")
    .in("object_path", paths);
  if (keptError) {
    console.error("Could not check which label files are still used", keptError);
    return;
  }
  const used = new Set((kept ?? []).map((label) => label.object_path));
  const unused = paths.filter((path) => !used.has(path));
  if (unused.length === 0) return;
  const { error } = await serviceRole.storage.from(LABEL_DESIGN_BUCKET).remove(unused);
  if (error) console.error(`Could not remove the label files of a deleted ${owner}`, error);
}

export async function copyBatchLabelDesignToRecipe(
  serviceRole: ServiceRole,
  batchId: string,
  recipeId: string,
  ownerId: string
) {
  const { data: batchLabel, error: batchLabelError } = await serviceRole
    .from("batch_label_designs")
    .select("object_path, file_name, content_type, size_bytes")
    .eq("batch_id", batchId)
    .maybeSingle();
  if (batchLabelError) {
    throw new Error(`Could not load batch label design: ${batchLabelError.message}`);
  }
  if (!batchLabel) return false;

  const { data: existingLabel, error: existingLabelError } = await serviceRole
    .from("recipe_label_designs")
    .select("recipe_id")
    .eq("recipe_id", recipeId)
    .maybeSingle();
  if (existingLabelError) {
    throw new Error(`Could not check recipe label design: ${existingLabelError.message}`);
  }
  if (existingLabel) return false;

  const extension = labelDesignExtension(batchLabel.content_type);
  if (!extension) {
    throw new Error("Batch label design has an unsupported file type");
  }

  const objectPath = `${ownerId}/recipes/${recipeId}/${randomUUID()}.${extension}`;
  await ensurePrivateLabelDesignBucket(serviceRole);
  const { error: copyError } = await serviceRole.storage
    .from(LABEL_DESIGN_BUCKET)
    .copy(batchLabel.object_path, objectPath);
  if (copyError) {
    throw new Error(`Could not copy batch label design to recipe: ${copyError.message}`);
  }

  const { error: insertError } = await serviceRole
    .from("recipe_label_designs")
    .insert({
      recipe_id: recipeId,
      owner_id: ownerId,
      object_path: objectPath,
      file_name: batchLabel.file_name,
      content_type: batchLabel.content_type,
      size_bytes: batchLabel.size_bytes,
    });
  if (insertError) {
    const { error: cleanupError } = await serviceRole.storage
      .from(LABEL_DESIGN_BUCKET)
      .remove([objectPath]);
    if (cleanupError) {
      console.error("Could not clean up an incomplete recipe label transfer", cleanupError);
    }

    if (insertError.code === "23505") {
      const { data: concurrentLabel, error: concurrentLabelError } = await serviceRole
        .from("recipe_label_designs")
        .select("recipe_id")
        .eq("recipe_id", recipeId)
        .maybeSingle();
      if (!concurrentLabelError && concurrentLabel) return false;
    }

    throw new Error(`Could not save transferred recipe label design: ${insertError.message}`);
  }

  return true;
}
