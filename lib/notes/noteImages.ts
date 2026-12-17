import { randomUUID } from "node:crypto";
import type { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

export const NOTE_IMAGE_BUCKET = "user-note-images";
export const MAX_NOTE_IMAGE_SIZE = 5 * 1024 * 1024;
const IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function noteImageExtension(contentType: string) {
  return IMAGE_TYPES.get(contentType);
}

export function isValidNoteImageSignature(contentType: string, header: Uint8Array) {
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
  return (
    contentType === "image/webp" &&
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

export function sanitizeNoteImageName(fileName: string, extension: string) {
  return fileName.replace(/[\\/\0-\x1f\x7f]/g, "_").slice(0, 255) ||
    `note-image.${extension}`;
}

export async function ensurePrivateNoteImageBucket(serviceRole: ServiceRole) {
  const options = {
    public: false,
    fileSizeLimit: MAX_NOTE_IMAGE_SIZE,
    allowedMimeTypes: [...IMAGE_TYPES.keys()],
  };
  const { error } = await serviceRole.storage.createBucket(NOTE_IMAGE_BUCKET, options);
  if (!error) return;

  const { data: buckets, error: listError } = await serviceRole.storage.listBuckets();
  if (listError || !buckets?.some((bucket) => bucket.name === NOTE_IMAGE_BUCKET)) {
    console.error("Could not create private note image bucket", error, listError);
    throw new Error("Note image storage is unavailable");
  }
  const { error: updateError } = await serviceRole.storage.updateBucket(
    NOTE_IMAGE_BUCKET,
    options
  );
  if (updateError) {
    console.error("Could not configure private note image bucket", updateError);
    throw new Error("Note image storage is unavailable");
  }
}

export async function createNoteImageUrl(serviceRole: ServiceRole, objectPath: string) {
  const { data, error } = await serviceRole.storage
    .from(NOTE_IMAGE_BUCKET)
    .createSignedUrl(objectPath, 3600);
  if (error || !data?.signedUrl) {
    console.error("Could not create signed URL for note image", error);
    throw new Error("Could not load note image");
  }
  return data.signedUrl;
}

export function createNoteImagePath(userId: string, noteId: string, extension: string) {
  return `${userId}/${noteId}/${randomUUID()}.${extension}`;
}
