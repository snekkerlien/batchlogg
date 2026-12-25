"use client";

import { useEffect, useState } from "react";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { usualEfficiency } from "@/lib/brewing/gravityEstimate";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";

/** The efficiency of the brewer's own latest all-grain beers, or null when it isn't known. */
export function useUsualEfficiency(enabled: boolean) {
  const { user } = useAuthContext();
  const userId = user?.id;
  const [usual, setUsual] = useState<ReturnType<typeof usualEfficiency>>(null);

  useEffect(() => {
    if (!enabled || !userId) return;
    let active = true;
    void (async () => {
      // A split batch has another volume than the malts were mashed for.
      const { data: batches, error } = await supabaseBrowser
        .from("batches")
        .select("og, volume_l, malts, brew_process, recipe_id")
        .eq("user_id", userId)
        .eq("type", "Beer")
        .eq("beer_subtype", "all_grain")
        .is("split_at", null)
        .is("split_parent_batch_id", null)
        .order("startdato", { ascending: false })
        .limit(30);
      if (error) throw error;
      const recipeIds = [...new Set((batches ?? []).map((batch) => batch.recipe_id).filter(Boolean))];
      const { data: recipes, error: recipesError } = recipeIds.length
        ? await supabaseBrowser.from("recipes").select("id, og").in("id", recipeIds)
        : { data: [], error: null };
      if (recipesError) throw recipesError;
      const gravities = new Map((recipes ?? []).map((recipe) => [recipe.id, recipe.og]));
      if (active) setUsual(usualEfficiency((batches ?? []).map((batch) => ({ ...batch, recipe_og: gravities.get(batch.recipe_id) }))));
    })().catch((error) => console.error("Could not work out the usual efficiency", error));
    return () => {
      active = false;
    };
  }, [enabled, userId]);

  return usual;
}
