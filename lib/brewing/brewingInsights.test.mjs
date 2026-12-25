import assert from "node:assert/strict";
import { test } from "node:test";
import "../testing/alias.mjs";

const { calculateBrewingInsights } = await import("./brewingInsights.ts");

test("brewing insights summarize batches, recipes, ingredients, and dates", () => {
  const insights = calculateBrewingInsights(
    [
      {
        id: "1",
        name: "First batch",
        type: "Beer",
        startdato: "2024-02-01",
        volume_l: 20,
        recipe_id: "recipe-1",
        rating: 5,
        yeast: "Ale yeast",
        malts: [{ name: "Pale malt" }],
        hops: [{ name: "Citra" }],
      },
      {
        id: "2",
        name: "Second batch",
        type: "Beer",
        startdato: "2025-02-12",
        volume_l: "18",
        recipe_snapshot: { name: "House IPA" },
        rating: 4,
        yeast: "Ale yeast",
        ingredients: [{ ingredient: "Pale malt" }],
        hops: [{ name: "Citra" }],
      },
      {
        id: "3",
        name: "Mead",
        type: "Mead",
        startdato: "2025-03-03",
        volume_l: null,
        rating: 2,
        honey_type: "Wildflower honey",
      },
    ],
    [{ id: "recipe-1", name: "House IPA" }]
  );

  assert.equal(insights.totalBatches, 3);
  assert.equal(insights.totalVolumeL, 38);
  assert.equal(insights.averageBatchRating, 11 / 3);
  assert.equal(insights.ratedBatchCount, 3);
  assert.deepEqual(insights.favoriteBrewType, { name: "Beer", count: 2 });
  assert.deepEqual(insights.highestRatedBatch, { name: "First batch", rating: 5 });
  assert.deepEqual(insights.highestRatedRecipe, {
    name: "House IPA",
    rating: 4.5,
    count: 2,
  });
  assert.deepEqual(insights.mostBrewedRecipe, { name: "House IPA", count: 2 });
  assert.deepEqual(insights.mostUsedYeast, { name: "Ale yeast", count: 2 });
  assert.deepEqual(insights.mostUsedIngredient, { name: "Citra", count: 2 });
  assert.deepEqual(insights.firstRecordedBatch, {
    name: "First batch",
    date: "2024-02-01",
  });
  assert.deepEqual(insights.mostActiveMonth, { month: 2, count: 2 });
});

test("brewing insights return empty aggregates for missing or invalid values", () => {
  const insights = calculateBrewingInsights(
    [
      {
        id: "1",
        name: null,
        type: null,
        startdato: "not-a-date",
        volume_l: "invalid",
      },
    ],
    []
  );

  assert.equal(insights.totalBatches, 1);
  assert.equal(insights.totalVolumeL, 0);
  assert.equal(insights.averageBatchRating, null);
  assert.equal(insights.ratedBatchCount, 0);
  assert.deepEqual(insights.favoriteBrewType, { name: "Other", count: 1 });
  assert.equal(insights.highestRatedBatch, null);
  assert.equal(insights.highestRatedRecipe, null);
  assert.equal(insights.mostBrewedRecipe, null);
  assert.equal(insights.mostUsedYeast, null);
  assert.equal(insights.mostUsedIngredient, null);
  assert.equal(insights.firstRecordedBatch, null);
  assert.equal(insights.mostActiveMonth, null);
});
