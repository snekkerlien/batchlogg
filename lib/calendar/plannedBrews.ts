import type { SupabaseClient } from "@supabase/supabase-js";

export type PlannedBrewCalendarEntry = { id: string; date: string; name: string | null; volume: number; vesselId: string | null };

export async function loadPlannedBrewEntries(
  serviceRole: SupabaseClient,
  userId: string
): Promise<{ entries: PlannedBrewCalendarEntry[]; error: unknown }> {
  const { data, error } = await serviceRole
    .from("planned_brews")
    .select("id, planned_date, volume_l, kar_id, recipe:recipes(name)")
    .eq("user_id", userId)
    .order("planned_date")
    .order("created_at");
  if (error) {
    // The rest of the calendar must keep working until the migration is applied.
    return { entries: [], error: ["42P01", "PGRST200", "PGRST205"].includes(error.code ?? "") ? null : error };
  }
  const rows = (data ?? []) as unknown as {
    id: string;
    planned_date: string;
    volume_l: number;
    kar_id: string | null;
    recipe: { name: string | null } | null;
  }[];
  return {
    entries: rows.map((row) => ({
      id: row.id,
      date: row.planned_date,
      name: row.recipe?.name ?? null,
      volume: Number(row.volume_l),
      vesselId: row.kar_id,
    })),
    error: null,
  };
}
