import type { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export type BatchActivityType =
  | "shared_note"
  | "tasting_note"
  | "batch_note"
  | "photo"
  | "gravity_reading";

export async function recordBatchActivity(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  batchId: string,
  actorId: string,
  activityType: BatchActivityType,
  content: string
) {
  const { error } = await serviceRole.from("batch_activity").insert({
    batch_id: batchId,
    actor_id: actorId,
    activity_type: activityType,
    content: content.slice(0, 2000),
  });
  if (error) {
    console.error("Could not record batch activity", error);
    return false;
  }
  return true;
}
