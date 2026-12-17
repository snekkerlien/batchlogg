import assert from "node:assert/strict";
import test from "node:test";
import { getNoteReferenceIds } from "./references.ts";

test("note references are grouped by record type and deduplicated", () => {
  assert.deepEqual(
    getNoteReferenceIds(
      [
        { type: "recipe", id: "123e4567-e89b-12d3-a456-426614174000" },
        { type: "batch", id: "123e4567-e89b-12d3-a456-426614174001" },
        { type: "recipe", id: "123e4567-e89b-12d3-a456-426614174000" },
        { type: "shared-recipe", id: "ignored" },
      ]
    ),
    {
      recipeIds: ["123e4567-e89b-12d3-a456-426614174000"],
      batchIds: ["123e4567-e89b-12d3-a456-426614174001"],
    }
  );
});
