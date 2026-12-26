import assert from "node:assert/strict";
import { test } from "node:test";
import { getOwnAvatarFile, isAnimatedPicture } from "./avatar.ts";

const project = "https://project.supabase.co";
const address = (file) => `${project}/storage/v1/object/public/avatars/${file}`;
const own = (url) => getOwnAvatarFile(url, "user-a", project);

test("finds the picture a user uploaded", () => {
  assert.equal(own(address("user-a-1700000000")), "user-a-1700000000");
  assert.equal(own(`${address("user-a-1.png")}?t=5`), "user-a-1.png");
});

test("ignores other people's pictures and other addresses", () => {
  for (const url of [
    address("user-b-1"),
    address("user-a-1%2F..%2Fuser-b-1"),
    address("folder/user-a-1"),
    address("%E0%A4%A"),
    "https://evil.example/storage/v1/object/public/avatars/user-a-1",
    `${project}/storage/v1/object/public/batch-images/user-a-1`,
    "not an address", "", null, 5,
  ]) {
    assert.equal(own(url), null, String(url));
  }
});

test("moving pictures are recognized from the file itself", () => {
  const bytes = (...parts) => new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? [...part].map((letter) => letter.charCodeAt(0)) : part)));
  const chunk = (kind, length = 0) => bytes([0, 0, 0, length], kind, Array(length + 4).fill(0));
  const png = (...chunks) => bytes([137], "PNG", [13, 10, 26, 10], ...chunks.map((part) => [...part]));
  assert.equal(isAnimatedPicture(bytes("GIF89a", [1, 0])), true);
  assert.equal(isAnimatedPicture(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0], [0b10, 0, 0, 0])), true);
  assert.equal(isAnimatedPicture(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0], [0b10000, 0, 0, 0])), false);
  assert.equal(isAnimatedPicture(png(chunk("IHDR", 13), chunk("acTL", 8), chunk("IDAT", 4))), true);
  assert.equal(isAnimatedPicture(png(chunk("IHDR", 13), chunk("IDAT", 4), chunk("acTL", 8))), false);
  assert.equal(isAnimatedPicture(bytes([0xff, 0xd8, 0xff, 0xe0], "JFIF")), false);
  assert.equal(isAnimatedPicture(new Uint8Array()), false);
});
