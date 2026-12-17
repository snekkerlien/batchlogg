import assert from "node:assert/strict";
import test from "node:test";
import {
  copyBatchLabelDesignToRecipe,
  isValidLabelDesignFileSignature,
  labelDesignExtension,
} from "./labelDesigns.ts";

test("label design file signatures match their declared formats", () => {
  const signatures = [
    ["image/jpeg", [0xff, 0xd8, 0xff]],
    ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ["image/webp", [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]],
    ["application/pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ];

  for (const [contentType, signature] of signatures) {
    assert.equal(isValidLabelDesignFileSignature(contentType, new Uint8Array(signature)), true);
    assert.equal(isValidLabelDesignFileSignature("text/plain", new Uint8Array(signature)), false);
  }
  assert.equal(isValidLabelDesignFileSignature("image/png", new Uint8Array([0x89])), false);
  assert.equal(labelDesignExtension("image/webp"), "webp");
  assert.equal(labelDesignExtension("text/plain"), undefined);
});

test("batch label design is copied to a recipe without replacing an existing recipe design", async () => {
  const recipeId = "recipe-123";
  const ownerId = "owner-456";
  const batchLabel = {
    object_path: "uploader/batch-789/label.webp",
    file_name: "label.webp",
    content_type: "image/webp",
    size_bytes: 4096,
  };
  const calls = { copy: [], insert: null };
  const serviceRole = {
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({
          data: table === "batch_label_designs" ? batchLabel : null,
          error: null,
        }),
        insert: async (record) => {
          calls.insert = record;
          return { error: null };
        },
      };
    },
    storage: {
      createBucket: async () => ({ error: null }),
      from() {
        return {
          copy: async (fromPath, toPath) => {
            calls.copy.push({ fromPath, toPath });
            return { error: null };
          },
        };
      },
    },
  };

  assert.equal(
    await copyBatchLabelDesignToRecipe(serviceRole, "batch-789", recipeId, ownerId),
    true
  );
  assert.match(calls.insert.object_path, new RegExp(`^${ownerId}/recipes/${recipeId}/[0-9a-f-]+\\.webp$`));
  assert.deepEqual(calls.copy, [
    {
      fromPath: batchLabel.object_path,
      toPath: calls.insert.object_path,
    },
  ]);
  assert.equal(calls.insert.recipe_id, recipeId);
  assert.equal(calls.insert.owner_id, ownerId);
  assert.equal(calls.insert.file_name, batchLabel.file_name);
  assert.equal(calls.insert.content_type, batchLabel.content_type);

  const existingRecipeRole = {
    ...serviceRole,
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({
          data: table === "batch_label_designs" ? batchLabel : { recipe_id: recipeId },
          error: null,
        }),
      };
    },
  };
  assert.equal(
    await copyBatchLabelDesignToRecipe(existingRecipeRole, "batch-789", recipeId, ownerId),
    false
  );
  assert.equal(calls.copy.length, 1);
});
