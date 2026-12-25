import assert from "node:assert/strict";
import { test } from "node:test";
import { getSafeRedirect } from "./safeRedirect.ts";

test("keeps pages on this site", () => {
  for (const path of ["/dashboard", "/kar/1?tab=notes#log", "/recipes?start=a%2Fb", "/"]) {
    assert.equal(getSafeRedirect(path), path);
  }
});

test("never leads to another site or runs a script", () => {
  for (const value of [
    null, undefined, "", "dashboard", "https://evil.example", "//evil.example", "/\\evil.example",
    "\\\\evil.example", "/\t/evil.example", "/.//evil.example", "/x/..//evil.example",
    "javascript:alert(1)", " javascript:alert(1)", "data:text/html,x",
  ]) {
    assert.equal(getSafeRedirect(value), "/dashboard", String(value));
  }
});
