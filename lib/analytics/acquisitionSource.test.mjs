import assert from "node:assert/strict";
import test from "node:test";
import { getAcquisitionSource, inferAcquisitionSource } from "./acquisitionSource.ts";

test("signup attribution distinguishes search engines from tagged visit cards", () => {
  assert.equal(
    inferAcquisitionSource("https://www.google.com/search?q=brewing", "", "batchlogg.com"),
    "search"
  );
  assert.equal(
    inferAcquisitionSource("", "?utm_source=visit_card", "batchlogg.com"),
    "visit_card"
  );
  assert.equal(
    inferAcquisitionSource("", "?utm_source=visit-card", "batchlogg.com"),
    "visit_card"
  );
  assert.equal(
    inferAcquisitionSource("", "", "batchlogg.com", "/visit-card"),
    "visit_card"
  );
  assert.equal(getAcquisitionSource("visit_card"), "visit_card");
  assert.equal(getAcquisitionSource("https://example.com/referrer"), null);
});
