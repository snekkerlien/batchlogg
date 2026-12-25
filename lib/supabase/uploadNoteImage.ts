import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "batch-images";
export const MAX_BATCH_IMAGE_SIZE = 10 * 1024 * 1024;
const IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["image/avif", "avif"],
  ["image/heic", "heic"],
  ["image/heif", "heif"],
]);

/**
 * Saves a picture for a batch note and returns its public address.
 * The caller must have checked that the user may add notes to the batch.
 */
export async function uploadNoteImage(serviceRole: SupabaseClient, file: File, batchId: string) {
  const extension = IMAGE_TYPES.get(file.type);
  if (!extension) throw new Error("Unsupported image type");
  if (file.size > MAX_BATCH_IMAGE_SIZE) throw new Error("The image is too large");

  // A random name, so the address of a picture can't be guessed.
  const filePath = `${batchId}/${randomUUID()}.${extension}`;
  const { error } = await serviceRole.storage
    .from(BUCKET)
    .upload(filePath, file, { contentType: file.type });
  if (error) {
    console.error("Could not upload a batch note image", error);
    throw new Error("Could not upload the image");
  }
  return serviceRole.storage.from(BUCKET).getPublicUrl(filePath).data.publicUrl;
}
