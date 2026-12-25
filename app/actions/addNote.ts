"use server";

import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { uploadNoteImage } from "@/lib/supabase/uploadNoteImage";
import { revalidatePath } from "next/cache";
import { validatePublicMentions } from "@/lib/community/mentions";
import { recordBatchActivity } from "@/lib/brewing/batchActivity";

export async function addNote(formData: FormData): Promise<{ activityWarning: boolean }> {
  const { supabase, serviceRole } = await supabaseServer();

  const batchId = formData.get("batch_id")?.toString();
  const karId = formData.get("kar_id")?.toString();
  const noteRaw = formData.get("note")?.toString() ?? "";
  const imageFile = formData.get("image") as File | null;

  const note = noteRaw.trim(); // ⭐ ren tekst

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Authentication required");
  if (!batchId || !karId) throw new Error("Batch and vessel IDs are required.");
  if (!(await validatePublicMentions(serviceRole, user.id, note))) {
    throw new Error("Only your own currently public recipes and batches can be tagged.");
  }

  const { data: batch, error: batchError } = await supabase
    .from("batches")
    .select("id, aktivt_kar")
    .eq("id", batchId)
    .eq("aktivt_kar", karId)
    .maybeSingle();
  if (batchError) throw new Error(`Could not verify batch access: ${batchError.message}`);
  if (!batch) throw new Error("Batch not found or access denied.");

  // ⭐ NYTT: Tillat bilde uten tekst, men stopp hvis begge er tomme
  if (!note && !imageFile) {
    return { activityWarning: false };
  }

  let imageUrl: string | null = null;

  // Last opp bilde hvis det finnes
  if (imageFile && imageFile.size > 0) {
    imageUrl = await uploadNoteImage(serviceRole, imageFile, batchId);
  }

  const { error: insertError } = await supabase
    .from("batch_notes")
    .insert({
      batch_id: batchId,
      user_id: user.id,
      note: note || null,          // ⭐ tekst eller null
      image_url: imageUrl,         // ⭐ bilde eller null
      note_type: imageUrl ? "image" : "text",
    });

  if (insertError) throw new Error(`Could not save note: ${insertError.message}`);
  const activityRecorded = await recordBatchActivity(
    serviceRole,
    batchId,
    user.id,
    imageUrl ? "photo" : "batch_note",
    note
  );
  revalidatePath(`/kar/${karId}`);

  return { activityWarning: !activityRecorded };
}
