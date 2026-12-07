import assert from "node:assert/strict";
import { test } from "node:test";
import { parseYeastPackageCount } from "./yeastPackageCount.ts";

test("yeast package count accepts blank or positive whole numbers", () => {
  assert.equal(parseYeastPackageCount(null), null);
  assert.equal(parseYeastPackageCount("  "), null);
  assert.equal(parseYeastPackageCount("2"), 2);
  assert.equal(parseYeastPackageCount(3), 3);
});

test("yeast package count rejects non-integers and values outside the database range", () => {
  for (const value of ["0", "-1", "1.5", "no", "2147483648", true]) {
    assert.throws(() => parseYeastPackageCount(value));
  }
});
