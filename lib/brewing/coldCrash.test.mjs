import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import * as dryHopSchedule from "./dryHopSchedule.ts";

const ts = createRequire(import.meta.url)("typescript");
const coldCrash = {};
new Function(
  "exports",
  "require",
  ts.transpileModule(readFileSync(new URL("./coldCrash.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
)(coldCrash, () => dryHopSchedule);
const { coldCrashCalendarEntries, coldCrashPlanError, parseColdCrash, resolveColdCrash } = coldCrash;

const plan = { startDate: "2026-12-28", days: 2, temperature: 2, doneDate: null };
const batch = {
  id: "b1",
  name: "IPA",
  type: "Beer",
  dry_hops: [{ name: "Citra", amount: "50", contact: "4" }],
  dry_hop_startdate: "2026-12-29",
  finished_date: null,
  aktivt_kar: "k1",
  cold_crash: plan,
};
const dates = (changes) =>
  coldCrashCalendarEntries({ ...batch, ...changes }).map((entry) => [entry.date, entry.kind]);

test("a planned cold crash has a start and an end in the calendar", () => {
  assert.deepEqual(dates({}), [["2026-12-28", "start"], ["2026-12-30", "done"]]);
  assert.deepEqual(dates({ type: "Mead", dry_hops: null, dry_hop_startdate: null }), dates({}));
  assert.deepEqual(dates({ cold_crash: null }), []);
  assert.deepEqual(dates({ cold_crash: undefined }), []);
});

test("without its own date it starts when the dry hops are done and moves with them", () => {
  const cold_crash = { ...plan, startDate: null };
  assert.deepEqual(dates({ cold_crash }), [["2027-01-02", "start"], ["2027-01-04", "done"]]);
  assert.deepEqual(dates({ cold_crash, dry_hop_startdate: "2026-12-30" }), [
    ["2027-01-03", "start"],
    ["2027-01-05", "done"],
  ]);
  assert.deepEqual(dates({ cold_crash, dry_hop_startdate: null }), []);
  assert.deepEqual(dates({ cold_crash, dry_hops: [{ name: "Citra", amount: "50" }] }), []);
});

test("the day it was marked done replaces the planned end", () => {
  const done = (doneDate) => dates({ cold_crash: { ...plan, doneDate } });
  assert.deepEqual(done("2027-01-01"), [["2026-12-28", "start"], ["2027-01-01", "done"]]);
  assert.deepEqual(done("2026-12-27"), [["2026-12-27", "start"], ["2026-12-27", "done"]]);
  assert.equal(resolveColdCrash({ cold_crash: { ...plan, startDate: null, doneDate: "2026-12-27" } }).startDate, "2026-12-27");
});

test("entries after the batch is finished are dropped", () => {
  assert.deepEqual(dates({ finished_date: "2026-12-29T10:00:00Z" }), [["2026-12-28", "start"]]);
});

test("damaged values are replaced and invalid plans are refused", () => {
  assert.equal(parseColdCrash("x"), null);
  assert.equal(parseColdCrash([]), null);
  assert.deepEqual(parseColdCrash({ startDate: "2026-02-30", days: -1, temperature: "2" }), {
    startDate: null, days: 2, temperature: null, doneDate: null,
  });
  assert.equal(coldCrashPlanError(plan), null);
  assert.equal(coldCrashPlanError({ startDate: null, days: 1, temperature: null }), null);
  for (const bad of [{ startDate: "" }, { days: 0 }, { days: 61 }, { days: 1.5 }, { days: "2" }, { temperature: 21 }, { temperature: NaN }]) {
    assert.equal(typeof coldCrashPlanError({ ...plan, ...bad }), "string", JSON.stringify(bad));
  }
});
