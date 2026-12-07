import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBeerJson } from "./beerFileFormats.ts";

test("Batchlogg JSON imports preserve yeast package counts", () => {
  const [recipe] = parseBeerJson(
    JSON.stringify({
      name: "Imported recipe",
      type: "Beer",
      batch_size: { value: 20, unit: "L" },
      yeast_package_count: 2,
    })
  );
  assert.equal(recipe.yeast_package_count, 2);
});

test("BeerJSON imports reject invalid yeast package counts", () => {
  assert.throws(
    () =>
      parseBeerJson(
        JSON.stringify({
          name: "Imported recipe",
          yeast_package_count: 1.5,
        })
      ),
    /whole number of yeast packages/
  );
});
