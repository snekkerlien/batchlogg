import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetPages, recallPage, rememberPage } from "./pageMemory.ts";

test("a page is only recalled for the account it was shown to", () => {
  rememberPage("a", "dashboard", 1);
  rememberPage("a", "inventory", 2);
  assert.equal(recallPage("a", "dashboard"), 1);
  assert.equal(recallPage("b", "dashboard"), undefined);
  assert.equal(recallPage(undefined, "dashboard"), undefined);

  rememberPage("b", "dashboard", 3);
  assert.equal(recallPage("a", "inventory"), undefined);
  assert.equal(recallPage("b", "dashboard"), 3);
  assert.equal(recallPage("b", "inventory"), undefined);
});

test("signing out forgets everything", () => {
  rememberPage("a", "dashboard", 1);
  forgetPages();
  assert.equal(recallPage("a", "dashboard"), undefined);
  rememberPage(undefined, "dashboard", 1);
  assert.equal(recallPage(undefined, "dashboard"), undefined);
});
