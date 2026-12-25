import assert from "node:assert/strict";
import { test } from "node:test";
import { getOwnAvatarFile } from "./avatar.ts";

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
