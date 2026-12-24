import type { SupabaseClient } from "@supabase/supabase-js";

export const PICTURE_BUCKET = "brewcam-pictures";

/** Removes the files of deleted timelapses. The batch is already gone, so a failure is only logged. */
export async function removePictureFiles(serviceRole: SupabaseClient, batchIds: string[]) {
  for (const batchId of batchIds) {
    const bucket = serviceRole.storage.from(PICTURE_BUCKET);
    const { data: files, error: listError } = await bucket.list(batchId, { limit: 1000 });
    const { error } = files?.length
      ? await bucket.remove(files.map((file) => `${batchId}/${file.name}`))
      : { error: listError };
    if (error) console.error("Could not remove the timelapse pictures of a batch", batchId, error);
  }
}
