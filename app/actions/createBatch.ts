export const runtime = "nodejs";

"use server";

import { supabaseServer } from "../../lib/supabase/supabaseServerFinal";
import { revalidatePath } from "next/cache";
import { isBatchGuideDismissed } from "@/lib/brewing/batchGuide";
export async function createBatch(formData: FormData) {
  const { supabase, serviceRole } = supabaseServer();

  // Fetch user
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("No session – user is not logged in.");
  }

  const userId = user.id;
  // Fetch vessel ID (UUID)
  const karId = formData.get("kar") as string;

  if (!karId || typeof karId !== "string") {
    throw new Error("Fermentation vessel ID is missing or invalid.");
  }

  const { data: vessel, error: vesselError } = await supabase
    .from("kar")
    .select("id")
    .eq("id", karId)
    .eq("user_id", userId)
    .maybeSingle();

  if (vesselError || !vessel) {
    throw new Error("Fermentation vessel not found or not owned by this user.");
  }

  const { data: activeBatch, error: activeBatchError } = await supabase
    .from("batches")
    .select("id")
    .eq("aktivt_kar", karId)
    .in("status", ["Aktiv", "Sekundær", "secondary", "Conditioning"])
    .maybeSingle();

  if (activeBatchError) {
    throw new Error(`Could not verify vessel availability: ${activeBatchError.message}`);
  }

  if (activeBatch) {
    throw new Error("This fermentation vessel already contains an active batch.");
  }

  // Find next batch number, counted from 1 per user
  const { data: userBatches, error: userBatchesError } = await supabase
    .from("batches")
    .select("batchnummer")
    .eq("user_id", userId);
  if (userBatchesError) {
    throw new Error(`Could not check existing batches: ${userBatchesError.message}`);
  }
  const isFirstBatch = (userBatches ?? []).length === 0;

  const nextInt =
    Math.max(0, ...(userBatches ?? []).map((b) => Number(b.batchnummer) || 0)) + 1;
  const formattedBatchnummer = String(nextInt).padStart(4, "0");

  // Fetch fields
  const name = formData.get("name") as string;
  const volume_l = Number(formData.get("volume_l"));
  const startdato = formData.get("startdato") as string;
  const og = Number(formData.get("og"));
  const oppskrift = formData.get("oppskrift") as string;
  const type = formData.get("type") as string;

  const payload = {
    batchnummer_int: nextInt,
    batchnummer: formattedBatchnummer,
    aktivt_kar: karId,
    user_id: userId,
    name,
    volume_l,
    startdato,
    og,
    oppskrift,
    type,
    status: "Aktiv",
  };

  // Insert batch
  const { data: batch, error } = await supabase
    .from("batches")
    .insert(payload)
    .select()
    .single();

  if (error) {
    console.error("Could not create batch", error);
    throw new Error("Insert failed: " + error.message);
  }

  const sgInsert = await serviceRole.from("sg_readings").insert({
    batch_id: batch.id,
    sg: og,
    created_at: startdato,
  });
  if (sgInsert.error) {
    throw new Error(`Could not save the initial SG reading: ${sgInsert.error.message}`);
  }

  // Update vessel status
  const vesselUpdate = await supabase
    .from("kar")
    .update({ status: "Aktiv" })
    .eq("id", karId);

  if (vesselUpdate.error) {
    throw new Error(`Could not update vessel status: ${vesselUpdate.error.message}`);
  }

  // Revalidate correct path
  revalidatePath(`/kar/${karId}`);
  revalidatePath("/dashboard");

  return {
    showFirstBatchGuide:
      isFirstBatch && !isBatchGuideDismissed(user, "first-batch"),
  };
}
