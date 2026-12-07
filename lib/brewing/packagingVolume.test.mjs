import assert from "node:assert/strict";
import { test } from "node:test";
import { packagingVolumesExceedTotal } from "./packagingVolume.ts";

test("packaged portions cannot exceed the finished volume", () => {
  assert.equal(packagingVolumesExceedTotal(5, 5, 5), true);
  assert.equal(packagingVolumesExceedTotal(5, 5, null), false);
  assert.equal(packagingVolumesExceedTotal(5, null, 5), false);
  assert.equal(packagingVolumesExceedTotal(5, 5.01, null), true);
  assert.equal(packagingVolumesExceedTotal(5, null, 5.01), true);
  assert.equal(packagingVolumesExceedTotal(5, 2, 3), false);
  assert.equal(packagingVolumesExceedTotal(5, null, null), false);
  assert.equal(packagingVolumesExceedTotal(0.3, 0.1, 0.2), false);
  assert.equal(packagingVolumesExceedTotal(1e308, 1e308, 1e308), true);
});
