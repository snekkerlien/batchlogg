import type { SupabaseClient } from "@supabase/supabase-js";
import {
  dryHopCalendarEntries,
  type DryHopCalendarBatch,
  type DryHopCalendarEntry,
} from "@/lib/brewing/dryHopSchedule";

const PAGE_SIZE = 1000;

// Dry-hop dates for the user's batches. Pass `before` to skip schedules that start on or after it.
export async function loadDryHopEntries(
  serviceRole: SupabaseClient,
  userId: string,
  before?: string
): Promise<{ entries: DryHopCalendarEntry[]; error: unknown }> {
  const entries: DryHopCalendarEntry[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let query = serviceRole
      .from("batches")
      .select("id, name, type, dry_hops, dry_hop_startdate, dry_hops_added, finished_date, aktivt_kar")
      .eq("user_id", userId)
      .not("dry_hop_startdate", "is", null);
    if (before) query = query.lt("dry_hop_startdate", before);
    const { data, error } = await query
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      // The rest of the calendar must keep working until the dry-hop migration is applied.
      if (["42703", "PGRST204"].includes(error.code ?? "")) {
        console.error("Dry-hop dates are unavailable until their migration is applied", error);
        return { entries: [], error: null };
      }
      return { entries: [], error };
    }
    entries.push(...((data ?? []) as DryHopCalendarBatch[]).flatMap(dryHopCalendarEntries));
    if (!data || data.length < PAGE_SIZE) return { entries, error: null };
  }
}
