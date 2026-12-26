import type { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

/** The reminders that were set to taste a batch, so they can open the tasting note form. */
export async function loadTastingReminderIds(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string,
  reminderIds: string[]
): Promise<Set<string>> {
  if (!reminderIds.length) return new Set();
  const { data, error } = await serviceRole
    .from("batch_aging")
    .select("reminder_id")
    .eq("user_id", userId)
    .not("reminder_id", "is", null)
    .limit(1000);
  // The reminders still work without it, and then open the batch as usual.
  if (error) console.error("Could not check for tasting reminders", error);
  const wanted = new Set(reminderIds);
  return new Set((data ?? []).map((row) => row.reminder_id as string).filter((id) => wanted.has(id)));
}
