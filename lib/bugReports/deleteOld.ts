import type { SupabaseClient } from "@supabase/supabase-js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Follows the times in the privacy policy: bug reports for one year and server errors for 30 days. */
export async function deleteOldBugReports(serviceRole: SupabaseClient, now = Date.now()) {
  const removed: Record<string, number> = {};
  for (const [table, column, days] of [
    ["bug_reports", "created_at", 365],
    ["server_errors", "seen_at", 30],
  ] as const) {
    const { count, error } = await serviceRole
      .from(table)
      .delete({ count: "exact" })
      .lt(column, new Date(now - days * DAY_MS).toISOString());
    if (error) throw new Error(`Could not delete old rows from ${table}: ${error.message}`);
    removed[table] = count ?? 0;
  }
  return removed;
}
