import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { canAccessBatch } from "@/lib/brewing/batchAccess";
import {
  ensurePrivateLabelDesignBucket,
  getLabelDesignWithUrl,
  isValidLabelDesignFileSignature,
  LABEL_DESIGN_BUCKET,
  labelDesignExtension,
  MAX_LABEL_DESIGN_SIZE,
  sanitizeLabelFileName,
} from "@/lib/labels/labelDesigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getAuthorizedBatch(batchId: string) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return {
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }
  if (!UUID_PATTERN.test(batchId)) {
    return {
      response: NextResponse.json({ error: "Invalid batch identifier" }, { status: 400 }),
    };
  }

  const { data: batch, error: batchError } = await serviceRole
    .from("batches")
    .select("id, user_id, aktivt_kar")
    .eq("id", batchId)
    .maybeSingle();
  if (batchError) {
    console.error("Could not load batch for label design", batchError);
    return {
      response: NextResponse.json({ error: "Could not load label design" }, { status: 500 }),
    };
  }
  if (!batch) {
    return {
      response: NextResponse.json({ error: "Batch not found" }, { status: 404 }),
    };
  }

  let vesselOwnerId: string | null = null;
  let isVesselContributor = false;
  if (batch.aktivt_kar) {
    const [
      { data: vessel, error: vesselError },
      { data: contributor, error: contributorError },
    ] = await Promise.all([
      serviceRole
        .from("kar")
        .select("user_id")
        .eq("id", batch.aktivt_kar)
        .maybeSingle(),
      serviceRole
        .from("kar_contributors")
        .select("kar_id")
        .eq("kar_id", batch.aktivt_kar)
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    if (vesselError || contributorError) {
      console.error("Could not verify access to batch label design", vesselError || contributorError);
      return {
        response: NextResponse.json({ error: "Could not verify batch access" }, { status: 500 }),
      };
    }
    vesselOwnerId = vessel?.user_id ?? null;
    isVesselContributor = Boolean(contributor);
  }

  if (
    !canAccessBatch({
      batchOwnerId: batch.user_id,
      vesselOwnerId,
      viewerId: user.id,
      isVesselContributor,
    })
  ) {
    return {
      response: NextResponse.json({ error: "Batch access denied" }, { status: 403 }),
    };
  }

  return { user, serviceRole, batch };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getAuthorizedBatch(params.id);
  if ("response" in access) return access.response;

  const { data: label, error } = await access.serviceRole
    .from("batch_label_designs")
    .select("object_path, file_name, content_type, created_at")
    .eq("batch_id", access.batch.id)
    .maybeSingle();
  if (error) {
    console.error("Could not load batch label design", error);
    return NextResponse.json({ error: "Could not load label design" }, { status: 500 });
  }

  try {
    const result = await getLabelDesignWithUrl(access.serviceRole, label);
    return NextResponse.json(
      { label: result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Could not load label design" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getAuthorizedBatch(params.id);
  if ("response" in access) return access.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid label design upload" }, { status: 400 });
  }

  const entry = formData.get("file");
  if (!(entry instanceof File)) {
    return NextResponse.json({ error: "Choose a label design file" }, { status: 400 });
  }
  const extension = labelDesignExtension(entry.type);
  if (!extension) {
    return NextResponse.json(
      { error: "Label designs must be JPEG, PNG, WebP, or PDF files" },
      { status: 400 }
    );
  }
  if (entry.size === 0 || entry.size > MAX_LABEL_DESIGN_SIZE) {
    return NextResponse.json(
      { error: "Label design files must be smaller than 10 MB" },
      { status: 400 }
    );
  }
  const header = new Uint8Array(await entry.slice(0, 12).arrayBuffer());
  if (!isValidLabelDesignFileSignature(entry.type, header)) {
    return NextResponse.json(
      { error: "The selected file is not a valid label design" },
      { status: 400 }
    );
  }

  const { data: previousLabel, error: previousLabelError } = await access.serviceRole
    .from("batch_label_designs")
    .select("object_path")
    .eq("batch_id", access.batch.id)
    .maybeSingle();
  if (previousLabelError) {
    console.error("Could not check the existing batch label design", previousLabelError);
    return NextResponse.json({ error: "Could not upload label design" }, { status: 500 });
  }

  const safeName = sanitizeLabelFileName(entry.name, extension);
  const objectPath = `${access.user.id}/${access.batch.id}/${crypto.randomUUID()}.${extension}`;
  try {
    await ensurePrivateLabelDesignBucket(access.serviceRole);
    const { error: uploadError } = await access.serviceRole.storage
      .from(LABEL_DESIGN_BUCKET)
      .upload(objectPath, entry, { contentType: entry.type, upsert: false });
    if (uploadError) throw uploadError;

    const { data: label, error: saveError } = await access.serviceRole
      .from("batch_label_designs")
      .upsert(
        {
          batch_id: access.batch.id,
          owner_id: access.user.id,
          object_path: objectPath,
          file_name: safeName,
          content_type: entry.type,
          size_bytes: entry.size,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "batch_id" }
      )
      .select("object_path, file_name, content_type, created_at")
      .single();
    if (saveError) {
      const { error: cleanupError } = await access.serviceRole.storage
        .from(LABEL_DESIGN_BUCKET)
        .remove([objectPath]);
      if (cleanupError) {
        console.error("Could not clean up an incomplete label upload", cleanupError);
      }
      console.error("Could not save batch label design", saveError);
      return NextResponse.json({ error: "Could not save label design" }, { status: 500 });
    }

    let warning: string | undefined;
    if (previousLabel?.object_path && previousLabel.object_path !== objectPath) {
      const { error: cleanupError } = await access.serviceRole.storage
        .from(LABEL_DESIGN_BUCKET)
        .remove([previousLabel.object_path]);
      if (cleanupError) {
        console.error("Could not remove the replaced batch label design", cleanupError);
        warning = "The previous label design could not be removed from storage.";
      }
    }

    const result = await getLabelDesignWithUrl(access.serviceRole, label);
    return NextResponse.json({ label: result, warning });
  } catch (uploadError) {
    console.error("Could not upload batch label design", uploadError);
    return NextResponse.json({ error: "Could not upload label design" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getAuthorizedBatch(params.id);
  if ("response" in access) return access.response;

  const { data: label, error: labelError } = await access.serviceRole
    .from("batch_label_designs")
    .select("object_path")
    .eq("batch_id", access.batch.id)
    .maybeSingle();
  if (labelError) {
    console.error("Could not load batch label design for deletion", labelError);
    return NextResponse.json({ error: "Could not delete label design" }, { status: 500 });
  }
  if (!label) return NextResponse.json({ deleted: false });

  const { error: deleteError } = await access.serviceRole
    .from("batch_label_designs")
    .delete()
    .eq("batch_id", access.batch.id);
  if (deleteError) {
    console.error("Could not delete batch label design record", deleteError);
    return NextResponse.json({ error: "Could not delete label design" }, { status: 500 });
  }

  const { error: storageError } = await access.serviceRole.storage
    .from(LABEL_DESIGN_BUCKET)
    .remove([label.object_path]);
  if (storageError) {
    console.error("Label design was deleted but its stored file could not be removed", storageError);
    return NextResponse.json({
      deleted: true,
      warning: "The label design was removed from the batch, but its stored file could not be deleted.",
    });
  }

  return NextResponse.json({ deleted: true });
}
