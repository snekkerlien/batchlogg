import assert from "node:assert/strict";
import { test } from "node:test";
import "../testing/alias.mjs";

const { parseRecipeCsv, recipeCsvRowToInsert } = await import("./recipeCsv.ts");

test("recipe CSV imports preserve yeast package counts", () => {
  const [row] = parseRecipeCsv(
    "name,type,volume,yeast_package_count\nBatch,Beer,20,2"
  );
  assert.equal(recipeCsvRowToInsert(row, "user-id").yeast_package_count, 2);
});

test("recipe CSV imports reject non-positive or fractional yeast package counts", () => {
  for (const value of ["0", "1.5", "-1"]) {
    const [row] = parseRecipeCsv(
      `name,type,volume,yeast_package_count\nBatch,Beer,20,${value}`
    );
    assert.throws(() => recipeCsvRowToInsert(row, "user-id"));
  }
});
