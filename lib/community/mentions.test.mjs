import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseMessageMentions,
  validatePublicMentions,
} from "./mentions.ts";

const recipeId = "a4d57aa8-6d11-428c-bb19-51f91c48e0ba";
const batchId = "902ff911-aeec-4f58-80cc-912de7af76d9";
const shareToken = "A".repeat(43);

test("parses public items and private recipe links while retaining surrounding text", () => {
  assert.deepEqual(
    parseMessageMentions(
      `Try [@Pale%20Ale](batchlogg://recipe/${recipeId}?context=Beer%20%C2%B7%20IPA) with [@Summer%20Batch](batchlogg://batch/${batchId}) and [@Private%20IPA](batchlogg://shared-recipe/${shareToken})!`
    ),
    [
      { type: "recipe", id: recipeId, name: "Pale%20Ale", context: "Beer · IPA" },
      { type: "batch", id: batchId, name: "Summer%20Batch", context: undefined },
      { type: "shared-recipe", id: shareToken, name: "Private%20IPA", context: undefined },
    ]
  );
});

test("does not treat malformed or unsupported mention links as references", () => {
  assert.deepEqual(
    parseMessageMentions(
      `[@Hidden](batchlogg://recipe/not-a-uuid) [@Expired](batchlogg://shared-recipe/${shareToken.slice(1)}) [@Other](https://example.com)`
    ),
    []
  );
});

test("treats missing mention text as empty", () => {
  assert.deepEqual(parseMessageMentions(null), []);
  assert.deepEqual(parseMessageMentions(undefined), []);
});

test("private recipe links cannot be used in public mentions", async () => {
  const text = `[@Private%20IPA](batchlogg://shared-recipe/${shareToken})`;
  assert.equal(await validatePublicMentions({}, "user-id", text), false);
});
