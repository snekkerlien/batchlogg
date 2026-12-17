import assert from "node:assert/strict";
import test from "node:test";
import {
  isValidNoteImageSignature,
  noteImageExtension,
  sanitizeNoteImageName,
} from "./noteImages.ts";

test("note images accept only the supported raster formats and matching signatures", () => {
  assert.equal(noteImageExtension("image/jpeg"), "jpg");
  assert.equal(noteImageExtension("image/png"), "png");
  assert.equal(noteImageExtension("image/webp"), "webp");
  assert.equal(noteImageExtension("application/pdf"), undefined);
  assert.equal(isValidNoteImageSignature("image/jpeg", Uint8Array.from([0xff, 0xd8, 0xff])), true);
  assert.equal(
    isValidNoteImageSignature(
      "image/png",
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ),
    true
  );
  assert.equal(
    isValidNoteImageSignature(
      "image/webp",
      Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    ),
    true
  );
  assert.equal(isValidNoteImageSignature("image/png", Uint8Array.from([0xff, 0xd8, 0xff])), false);
});

test("note image filenames cannot contain path separators or control characters", () => {
  assert.equal(sanitizeNoteImageName("../secret.png", "png"), ".._secret.png");
  assert.equal(sanitizeNoteImageName("\0", "jpg"), "_");
  assert.equal(sanitizeNoteImageName("", "jpg"), "note-image.jpg");
});
