import type { SupabaseClient } from "@supabase/supabase-js";
import { brewDaySnapshotIsIncomplete, completeBrewDaySnapshot } from "@/lib/brewDays";

type SnapshotEvent = {
  id: string;
  host_id: string;
  recipe_id: string | null;
  recipe_snapshot: unknown;
};

/**
 * Returns the Brew Day recipe with every type-specific field. Brew Days created before the full
 * snapshot existed are completed once from the host's saved recipe and stored again.
 */
export async function loadBrewDayRecipe(serviceRole: SupabaseClient, event: SnapshotEvent) {
  if (!brewDaySnapshotIsIncomplete(event.recipe_snapshot) || !event.recipe_id) {
    return completeBrewDaySnapshot(event.recipe_snapshot, null);
  }
  const { data: recipe, error } = await serviceRole
    .from("recipes")
    .select("*")
    .eq("id", event.recipe_id)
    .eq("user_id", event.host_id)
    .maybeSingle();
  if (error) {
    console.error("Could not load the Brew Day recipe", error);
    return completeBrewDaySnapshot(event.recipe_snapshot, null);
  }
  const snapshot = completeBrewDaySnapshot(event.recipe_snapshot, recipe);
  if (recipe) {
    const { error: saveError } = await serviceRole
      .from("brew_day_events")
      .update({ recipe_snapshot: snapshot })
      .eq("id", event.id);
    if (saveError) console.error("Could not store the completed Brew Day recipe", saveError);
  }
  return snapshot;
}
