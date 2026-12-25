import { readYeasts } from "@/lib/recipes/yeasts";

export type BrewingInsightBatch = {
  id: string;
  name: string | null;
  type: string | null;
  startdato: string | null;
  volume_l: number | string | null;
  rating?: number | string | null;
  recipe_id?: string | null;
  recipe_snapshot?: unknown;
  yeast?: unknown;
  yeasts?: unknown;
  malts?: unknown;
  hops?: unknown;
  dry_hops?: unknown;
  ingredients?: unknown;
  fruits?: unknown;
  honey_type?: unknown;
  juice_type?: unknown;
  base_liquid?: unknown;
};

export type BrewingInsightRecipe = {
  id: string;
  name: string;
};

export type BrewingInsights = {
  totalBatches: number;
  totalVolumeL: number;
  averageBatchRating: number | null;
  ratedBatchCount: number;
  favoriteBrewType: { name: string; count: number } | null;
  highestRatedBatch: { name: string; rating: number } | null;
  highestRatedRecipe: { name: string; rating: number; count: number } | null;
  mostBrewedRecipe: { name: string; count: number } | null;
  mostUsedYeast: { name: string; count: number } | null;
  mostUsedIngredient: { name: string; count: number } | null;
  firstRecordedBatch: { name: string; date: string } | null;
  mostActiveMonth: { month: number; count: number } | null;
};

type NamedCount = { name: string; count: number };

function normalizedName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name ? name : null;
}

function countByName(counts: Map<string, NamedCount>, value: unknown) {
  const name = normalizedName(value);
  if (!name) return;
  const key = name.toLocaleLowerCase();
  const current = counts.get(key);
  if (current) current.count += 1;
  else counts.set(key, { name, count: 1 });
}

function mostFrequent(counts: Map<string, NamedCount>) {
  return [...counts.values()].sort(
    (left, right) => right.count - left.count || left.name.localeCompare(right.name)
  )[0] ?? null;
}

function dateOnly(value: string | null) {
  if (!value) return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? date
    : null;
}

function getSnapshotName(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return normalizedName((value as Record<string, unknown>).name);
}

function ingredientNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return normalizedName(item);
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const record = item as Record<string, unknown>;
      return normalizedName(record.name) ?? normalizedName(record.ingredient);
    })
    .filter((name): name is string => name !== null);
}

export function calculateBrewingInsights(
  batches: BrewingInsightBatch[],
  recipes: BrewingInsightRecipe[]
): BrewingInsights {
  const types = new Map<string, NamedCount>();
  const yeasts = new Map<string, NamedCount>();
  const ingredients = new Map<string, NamedCount>();
  const recipeCounts = new Map<string, NamedCount>();
  const recipeRatings = new Map<string, { name: string; total: number; count: number }>();
  const recipeNames = new Map(recipes.map((recipe) => [recipe.id, recipe.name]));
  const recipeIdsByName = new Map(
    recipes.map((recipe) => [recipe.name.trim().toLocaleLowerCase(), recipe.id])
  );
  const monthCounts = new Map<number, number>();
  let totalVolumeL = 0;
  let ratingTotal = 0;
  let ratedBatchCount = 0;
  let highestRatedBatch: BrewingInsights["highestRatedBatch"] = null;
  let firstRecordedBatch: BrewingInsights["firstRecordedBatch"] = null;

  for (const batch of batches) {
    countByName(types, normalizedName(batch.type) ?? "Other");
    for (const yeast of readYeasts(batch)) countByName(yeasts, yeast.name);

    const batchIngredients = new Set([
      ...ingredientNames(batch.malts),
      ...ingredientNames(batch.hops),
      ...ingredientNames(batch.dry_hops),
      ...ingredientNames(batch.ingredients),
      ...ingredientNames(batch.fruits),
      ...[batch.honey_type, batch.juice_type, batch.base_liquid]
        .map(normalizedName)
        .filter((name): name is string => name !== null),
    ]);
    for (const ingredient of batchIngredients) countByName(ingredients, ingredient);

    const volume = Number(batch.volume_l);
    if (Number.isFinite(volume) && volume > 0) totalVolumeL += volume;

    const snapshotName = getSnapshotName(batch.recipe_snapshot);
    const linkedRecipeId =
      batch.recipe_id ??
      (snapshotName
        ? recipeIdsByName.get(snapshotName.toLocaleLowerCase()) ?? null
        : null);
    const recipeName =
      (linkedRecipeId ? recipeNames.get(linkedRecipeId) : null) ??
      snapshotName;
    let recipeKey: string | null = null;
    if (recipeName) {
      recipeKey = linkedRecipeId
        ? `id:${linkedRecipeId}`
        : `name:${recipeName.toLocaleLowerCase()}`;
      const current = recipeCounts.get(recipeKey);
      if (current) current.count += 1;
      else recipeCounts.set(recipeKey, { name: recipeName, count: 1 });
    }

    const rating = Number(batch.rating);
    if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
      ratingTotal += rating;
      ratedBatchCount += 1;
      const batchName = normalizedName(batch.name) ?? "Batch";
      if (
        !highestRatedBatch ||
        rating > highestRatedBatch.rating ||
        (rating === highestRatedBatch.rating &&
          batchName.localeCompare(highestRatedBatch.name) < 0)
      ) {
        highestRatedBatch = { name: batchName, rating };
      }

      if (recipeKey && recipeName) {
        const current = recipeRatings.get(recipeKey);
        if (current) {
          current.total += rating;
          current.count += 1;
        } else {
          recipeRatings.set(recipeKey, { name: recipeName, total: rating, count: 1 });
        }
      }
    }

    const date = dateOnly(batch.startdato);
    if (!date) continue;
    const month = Number(date.slice(5, 7));
    monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);
    if (
      !firstRecordedBatch ||
      date < firstRecordedBatch.date ||
      (date === firstRecordedBatch.date &&
        (batch.name ?? "").localeCompare(firstRecordedBatch.name) < 0)
    ) {
      firstRecordedBatch = {
        name: normalizedName(batch.name) ?? "",
        date,
      };
    }
  }

  const mostActiveMonth = [...monthCounts.entries()]
    .map(([month, count]) => ({ month, count }))
    .sort((left, right) => right.count - left.count || left.month - right.month)[0] ?? null;
  const highestRatedRecipe = [...recipeRatings.values()]
    .map(({ name, total, count }) => ({ name, rating: total / count, count }))
    .sort(
      (left, right) =>
        right.rating - left.rating ||
        right.count - left.count ||
        left.name.localeCompare(right.name)
    )[0] ?? null;

  return {
    totalBatches: batches.length,
    totalVolumeL,
    averageBatchRating: ratedBatchCount ? ratingTotal / ratedBatchCount : null,
    ratedBatchCount,
    favoriteBrewType: mostFrequent(types),
    highestRatedBatch,
    highestRatedRecipe,
    mostBrewedRecipe: mostFrequent(recipeCounts),
    mostUsedYeast: mostFrequent(yeasts),
    mostUsedIngredient: mostFrequent(ingredients),
    firstRecordedBatch,
    mostActiveMonth,
  };
}
