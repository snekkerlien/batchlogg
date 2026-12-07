import assert from "node:assert/strict";
import { test } from "node:test";
import { canAccessBatch } from "./batchAccess.ts";

test("batch access includes the batch owner, vessel owner, and shared contributors only", () => {
  assert.equal(
    canAccessBatch({
      batchOwnerId: "brewer",
      vesselOwnerId: "vessel-owner",
      viewerId: "brewer",
      isVesselContributor: false,
    }),
    true
  );
  assert.equal(
    canAccessBatch({
      batchOwnerId: "brewer",
      vesselOwnerId: "vessel-owner",
      viewerId: "vessel-owner",
      isVesselContributor: false,
    }),
    true
  );
  assert.equal(
    canAccessBatch({
      batchOwnerId: "brewer",
      vesselOwnerId: "vessel-owner",
      viewerId: "contributor",
      isVesselContributor: true,
    }),
    true
  );
  assert.equal(
    canAccessBatch({
      batchOwnerId: "brewer",
      vesselOwnerId: "vessel-owner",
      viewerId: "unrelated-user",
      isVesselContributor: false,
    }),
    false
  );
});
