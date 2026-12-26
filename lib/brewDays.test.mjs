import assert from "node:assert/strict";
import { test } from "node:test";
import {
  brewDayBatchFormPath,
  brewDayImportNote,
  brewDayRecipeSnapshot,
  brewDaySnapshotIsIncomplete,
  brewDaySummaryNote,
  completeBrewDaySnapshot,
  isBrewDayLive,
  plannedBrewDayStart,
  plansWithoutBrewDay,
  parseBrewDayStart,
  validInviteeIds,
} from "./brewDays.ts";

test("older partial Brew Day snapshots are completed without overwriting what was frozen", () => {
  const recipe = { name: "Blanc v2", type: "Beer", additives: "Irish moss: 4 g", boil_time: "60", user_id: "secret" };
  const partial = { name: "Blanc", type: "Beer" };
  assert.equal(brewDaySnapshotIsIncomplete(partial), true);
  const completed = completeBrewDaySnapshot(partial, recipe);
  assert.equal(completed.name, "Blanc");
  assert.equal(completed.additives, "Irish moss: 4 g");
  assert.equal(completed.boil_time, "60");
  assert.equal("user_id" in completed, false);
  assert.equal(brewDaySnapshotIsIncomplete(completed), false);
  assert.equal(brewDaySnapshotIsIncomplete(brewDayRecipeSnapshot(recipe)), false);
});

test("Brew Day start must be a valid time that is not in the past", () => {
  const now = Date.parse("2026-12-16T10:00:00.000Z");
  assert.equal(parseBrewDayStart("2026-12-16T11:00:00Z", now), "2026-12-16T11:00:00.000Z");
  assert.equal(parseBrewDayStart("invalid", now), null);
  assert.equal(parseBrewDayStart(undefined, now), null);
  assert.equal(parseBrewDayStart("2026-12-16T09:58:00Z", now), null);
});

test("Brew Day stays live from its start until the host ends it", () => {
  const start = "2026-12-16T11:00:00.000Z";
  assert.equal(isBrewDayLive(start, null, Date.parse("2026-12-16T10:59:59Z")), false);
  assert.equal(isBrewDayLive(start, null, Date.parse(start)), true);
  assert.equal(isBrewDayLive(start, null, Date.parse("2026-12-18T11:00:00Z")), true);
  const ended = "2026-12-16T17:00:00.000Z";
  assert.equal(isBrewDayLive(start, ended, Date.parse("2026-12-16T16:59:59Z")), true);
  assert.equal(isBrewDayLive(start, ended, Date.parse(ended)), false);
});

test("Brew Day invitations reject malformed IDs and deduplicate valid friends", () => {
  const host = "a0000000-0000-4000-8000-000000000001";
  const friend = "b0000000-0000-4000-8000-000000000002";
  assert.deepEqual(validInviteeIds([friend, friend], host), [friend]);
  assert.equal(validInviteeIds([host], host), null);
  assert.equal(validInviteeIds(["not-an-id"], host), null);
  assert.equal(validInviteeIds(new Array(21).fill(friend), host), null);
});

test("Brew Day batch form path matches the recipe type and carries the Brew Day", () => {
  assert.equal(
    brewDayBatchFormPath("v1", "Beer", "r1", "e1"),
    "/kar/v1/new/beer?recipe=r1&brew_day=e1"
  );
  assert.equal(
    brewDayBatchFormPath("v1", "Hard Seltzer", "r1", "e1"),
    "/kar/v1/new/hard%20seltzer?recipe=r1&brew_day=e1"
  );
  assert.equal(brewDayBatchFormPath("v1", "Kombucha", "r1", "e1"), null);
  assert.equal(
    brewDayBatchFormPath("v1", "Beer", "r1", "e1", { volume: 12, planId: "p1" }),
    "/kar/v1/new/beer?recipe=r1&brew_day=e1&volume=12&plan=p1"
  );
});

test("planned brews are suggested from today on, until they have a Brew Day", () => {
  const now = new Date(2026, 11, 26, 14, 30).getTime();
  const plan = (recipe_id, planned_date) => ({ recipe_id, planned_date });
  const plans = [plan("a", "2026-12-25"), plan("a", "2026-12-26"), plan("b", "2026-12-28"), plan("a", "2026-12-28")];
  const hosted = [{ recipe_id: "b", starts_at: new Date(2026, 11, 28, 0, 30).toISOString() }, { recipe_id: null, starts_at: "2026-12-26T10:00:00Z" }];
  assert.deepEqual(plansWithoutBrewDay(plans, hosted, now), [plans[1], plans[3]]);
  assert.equal(plannedBrewDayStart("2026-12-28", now).getTime(), new Date(2026, 11, 28, 10).getTime());
  assert.equal(plannedBrewDayStart("2026-12-26", now).getTime(), new Date(2026, 11, 26, 15).getTime());
});

test("Imported Brew Day notes keep the author and skip photo file names", () => {
  assert.equal(brewDayImportNote("measurement", "ola", " OG 1.052 "), "📏 ola: OG 1.052");
  assert.equal(brewDayImportNote("photo", "ola", "IMG_1.jpg"), "📸 ola");
  assert.equal(
    brewDaySummaryNote("Blanc", ["ola", "kari"], "2026-12-16T10:00:00Z", "2026-12-16T14:05:00Z"),
    "🍻 Blanc · 👥 ola, kari · ⏱️ 4:05"
  );
  assert.equal(brewDaySummaryNote("Blanc", [], "2026-12-16T10:00:00Z", null), "🍻 Blanc");
});
