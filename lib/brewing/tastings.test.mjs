import assert from "node:assert/strict";
import test from "node:test";
import { mergeTastings, tastingHref, tastingInputError } from "./tastings.ts";

const now = Date.parse("2026-12-26T23:30:00Z");

test("a dated tasting note can be saved", () => {
  assert.equal(tastingInputError("2026-12-26", "Dry and fruity", now), null);
  assert.equal(tastingInputError("2026-12-27", "Already tomorrow in Norway", now), null);
  assert.equal(tastingInputError("2026-12-26", "a".repeat(2000), now), null);
});

test("notes without text, without a real date or too long are refused", () => {
  for (const [date, notes] of [
    ["2026-12-26", "   "], ["2026-12-26", null], ["2026-12-26", "a".repeat(2001)],
    ["2026-02-30", "Good"], ["26.12.2026", "Good"], [undefined, "Good"],
  ]) assert.match(tastingInputError(date, notes, now), /valid tasting date/);
});

test("a tasting can't be in the future", () => {
  assert.match(tastingInputError("2026-12-28", "Good", now), /future/);
});

test("the reminder link opens the batch with the form", () => {
  assert.equal(tastingHref("a b"), "/batch-history?batchId=a%20b&tasting=1");
});

test("the finishing note is placed by date among the other notes", () => {
  const note = (id, tasted_at, created_at) => ({ id, tasted_at, created_at, notes: id });
  const notes = [
    note("before", "2026-12-01", "2026-12-01T10:00:00Z"),
    note("first", "2026-12-20", "2026-12-20T10:00:00Z"),
    note("second", "2026-12-20", "2026-12-20T18:00:00Z"),
  ];
  assert.deepEqual(
    mergeTastings(notes, "Dry", "2026-12-10T12:00:00+00:00").map(({ id }) => id),
    ["second", "first", "finish", "before"]
  );
  assert.equal(mergeTastings(notes, "  ", "2026-12-10T12:00:00+00:00").length, 3);
});
