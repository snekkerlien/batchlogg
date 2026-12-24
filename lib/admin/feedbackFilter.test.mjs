import assert from "node:assert/strict";
import { test } from "node:test";
import { feedbackPath, parseFeedbackProduct } from "./feedbackFilter.ts";

test("only known apps can be used as a filter", () => {
  assert.equal(parseFeedbackProduct("connect"), "connect");
  assert.equal(parseFeedbackProduct("batchlogg"), "batchlogg");
  for (const value of ["", "other", "constructor", null, undefined, ["connect"]]) {
    assert.equal(parseFeedbackProduct(value), null);
  }
});

test("feedback links keep the filter and the result", () => {
  assert.equal(feedbackPath(null), "/admin/feedback");
  assert.equal(feedbackPath("connect"), "/admin/feedback?app=connect");
  assert.equal(feedbackPath("connect", { error: "audit" }), "/admin/feedback?app=connect&error=audit");
  assert.equal(feedbackPath(null, { deleted: "1" }), "/admin/feedback?deleted=1");
});
