import { scaleBrewProcess } from "@/lib/recipes/brewProcess";
import { getOtherRecipeIngredients } from "@/lib/recipes/otherRecipe";
import { parseSecondaryAdditions } from "@/lib/recipes/secondaryAdditions";
import { scaleVegetableProcess, VEGETABLES } from "@/lib/recipes/vegetables";

const NUMBER_FIELDS = ["honey_amount", "sugar_amount", "base_liquid_amount", "boil_volume"];

/** A volume in litres that someone chose for a recipe, or null when it can't be used. */
export function parseBatchVolume(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const volume = Number(value);
  return volume > 0 && volume <= 100_000 ? volume : null;
}

function scaleAmount(amount: unknown, unit: unknown, factor: number) {
  if (typeof amount !== "string" && typeof amount !== "number") return amount;
  const number = Number(String(amount).replace(",", "."));
  if (!String(amount).trim() || !Number.isFinite(number)) return amount;
  const decimals = ["g", "ml", "mg"].includes(String(unit ?? "").trim().toLowerCase()) ? 10 : 1000;
  const scaled = Math.round(number * factor * decimals) / decimals;
  return typeof amount === "number" ? scaled : String(scaled);
}

/**
 * The recipe with amounts for another volume. Additives and yeast stay as they are, since the right
 * amount doesn't follow the volume exactly.
 */
export function scaleRecipe<Recipe extends Record<string, unknown>>(recipe: Recipe, volume: number): Recipe {
  const factor = volume / Number(recipe.volume);
  if (!Number.isFinite(factor) || factor <= 0) return { ...recipe, volume };
  if (Math.abs(factor - 1) < 1e-9) return recipe;

  const scaleRows = (rows: unknown, defaultUnit: string) =>
    Array.isArray(rows)
      ? rows.map((row) =>
          row && typeof row === "object" && "amount" in row
            ? { ...row, amount: scaleAmount(row.amount, row.unit || defaultUnit, factor) }
            : row)
      : rows;

  const scaled: Record<string, unknown> = {
    ...recipe,
    volume,
    malts: scaleRows(recipe.malts, "kg"),
    hops: scaleRows(recipe.hops, "g"),
    dry_hops: scaleRows(recipe.dry_hops, "g"),
    fruits: scaleRows(recipe.fruits, "kg"),
  };
  for (const field of NUMBER_FIELDS) {
    if (field in recipe) scaled[field] = scaleAmount(recipe[field], "kg", factor);
  }
  if (recipe.type === VEGETABLES) {
    scaled.ingredients = scaleRows(recipe.ingredients, "g");
    scaled.brew_process = scaleVegetableProcess(recipe.brew_process, factor);
  } else if (recipe.brew_process) {
    scaled.brew_process = scaleBrewProcess(recipe.brew_process, factor);
  }
  if (recipe.type === "Other") {
    const items = scaleRows(getOtherRecipeIngredients(recipe.ingredients), "kg");
    scaled.ingredients = Array.isArray(recipe.ingredients) || !recipe.ingredients
      ? items
      : { ...recipe.ingredients, items };
  }
  const secondary = parseSecondaryAdditions(recipe.secondary_additions);
  if (secondary.fruits.length > 0) {
    scaled.secondary_additions = JSON.stringify({ ...secondary, fruits: scaleRows(secondary.fruits, "kg") });
  }
  return scaled as Recipe;
}
