import type { SupabaseClient } from "@supabase/supabase-js";
import {
  coldCrashCalendarEntries,
  type ColdCrashCalendarBatch,
  type ColdCrashCalendarEntry,
} from "@/lib/brewing/coldCrash";

const PAGE_SIZE = 1000;

// Cold crash dates for the user's batches.
export async function loadColdCrashEntries(
  serviceRole: SupabaseClient,
  userId: string
): Promise<{ entries: ColdCrashCalendarEntry[]; error: unknown }> {
  const entries: ColdCrashCalendarEntry[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await serviceRole
      .from("batches")
      .select("id, name, type, dry_hops, dry_hop_startdate, cold_crash, finished_date, aktivt_kar")
      .eq("user_id", userId)
      .not("cold_crash", "is", null)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      // The rest of the calendar must keep working until the cold crash migration is applied.
      if (["42703", "PGRST204"].includes(error.code ?? "")) {
        console.error("Cold crash dates are unavailable until their migration is applied", error);
        return { entries: [], error: null };
      }
      return { entries: [], error };
    }
    entries.push(...((data ?? []) as ColdCrashCalendarBatch[]).flatMap(coldCrashCalendarEntries));
    if (!data || data.length < PAGE_SIZE) return { entries, error: null };
  }
}
