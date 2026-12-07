import assert from "node:assert/strict";
import { test } from "node:test";
import { isFreeCalendarEventDateAllowed } from "./eventAccess.ts";

test("free calendar events are limited to the upcoming seven days", () => {
  assert.equal(isFreeCalendarEventDateAllowed("2026-12-07", "2026-12-07"), true);
  assert.equal(isFreeCalendarEventDateAllowed("2026-12-13", "2026-12-07"), true);
  assert.equal(isFreeCalendarEventDateAllowed("2026-12-14", "2026-12-07"), false);
  assert.equal(isFreeCalendarEventDateAllowed("2026-12-06", "2026-12-07"), false);
});
