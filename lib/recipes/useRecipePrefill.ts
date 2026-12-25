"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { translateRecipeError } from "@/lib/i18n/apiErrors";
import { scaleRecipe } from "@/lib/recipes/scaleRecipe";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";

export type SavedRecipe = Record<string, any> & {
  id: string;
  type: string;
};

function normalizeRecipeType(type: unknown) {
  if (typeof type !== "string") return "";
  const normalized = type.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
  return normalized === "hard seltzer" ? "seltzer" : normalized;
}

/** The volume of the planned brew that is being started, when there is one. */
async function loadPlannedVolume(recipeId: string) {
  const planId = new URLSearchParams(window.location.search).get("plan");
  if (!planId) return null;
  const { data, error } = await supabaseBrowser
    .from("planned_brews")
    .select("volume_l")
    .eq("id", planId)
    .eq("recipe_id", recipeId)
    .maybeSingle();
  if (error) throw new Error("Could not load recipe.");
  return data ? Number(data.volume_l) : null;
}

export function useRecipePrefill(recipeId?: string, expectedType?: string) {
  const { t } = useTranslation();
  const [recipe, setRecipe] = useState<SavedRecipe | null>(null);
  const [loading, setLoading] = useState(Boolean(recipeId));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!recipeId) {
      setRecipe(null);
      setLoading(false);
      setError("");
      return;
    }

    const controller = new AbortController();
    setRecipe(null);
    setLoading(true);
    setError("");

    const plannedVolume = loadPlannedVolume(recipeId);
    // Handled below, but it may fail before the recipe has arrived.
    plannedVolume.catch(() => {});
    fetch(`/api/recipes/${encodeURIComponent(recipeId)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Could not load recipe.");
        }
        return result.recipe as SavedRecipe;
      })
      .then(async (loadedRecipe) => {
        const typeMatches =
          normalizeRecipeType(loadedRecipe.type) === normalizeRecipeType(expectedType);
        if (!typeMatches) {
          throw new Error("This recipe does not match the batch type.");
        }
        const volume = await plannedVolume;
        if (controller.signal.aborted) return;
        setRecipe(volume ? scaleRecipe(loadedRecipe, volume) : loadedRecipe);
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load recipe for batch", loadError);
        setError(loadError instanceof Error ? loadError.message : "Could not load recipe.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [expectedType, recipeId]);

  return { recipe, loading, error: error ? translateRecipeError(error, t) : "" };
}
