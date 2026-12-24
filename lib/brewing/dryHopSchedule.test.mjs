import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDryHopSchedule,
  dryHopCalendarEntries,
  isCalendarDate,
  parseDryHops,
} from "./dryHopSchedule.ts";

const batch = {
  id: "b1",
  name: "IPA",
  type: "Beer",
  dry_hops: [
    { name: "Mosaic", amount: "30", contact: "3" },
    { name: "Citra", amount: "50", contact: "7" },
    { name: "Galaxy", amount: "20", contact: "3" },
  ],
  dry_hop_startdate: "2026-12-28",
  finished_date: null,
  aktivt_kar: "k1",
};
const summary = (entries) =>
  entries.map((entry) => [entry.date, entry.kind, entry.hops.map((hop) => hop.name).join("+")]);

test("the longest contact time goes in first and everything finishes together", () => {
  assert.deepEqual(summary(dryHopCalendarEntries(batch)), [
    ["2026-12-28", "add", "Citra"],
    ["2027-01-01", "add", "Mosaic+Galaxy"],
    ["2027-01-04", "done", ""],
  ]);
});

test("nothing is scheduled without a start date, without dry hops or for other batch types", () => {
  assert.deepEqual(dryHopCalendarEntries({ ...batch, dry_hop_startdate: null }), []);
  assert.deepEqual(dryHopCalendarEntries({ ...batch, dry_hops: null }), []);
  assert.deepEqual(dryHopCalendarEntries({ ...batch, dry_hops: [{ name: " ", contact: "3" }] }), []);
  assert.deepEqual(dryHopCalendarEntries({ ...batch, type: "Mead" }), []);
});

test("dates after the batch was finished are left out", () => {
  assert.deepEqual(
    summary(dryHopCalendarEntries({ ...batch, finished_date: "2027-01-02T10:00:00Z" })),
    [
      ["2026-12-28", "add", "Citra"],
      ["2027-01-01", "add", "Mosaic+Galaxy"],
    ]
  );
});

test("hops without a usable contact time go in on the start day", () => {
  const hops = parseDryHops("Beer", [
    { name: "Citra", amount: "", contact: "" },
    { name: "Saaz", amount: 10, contact: 4320 },
    { name: "Mosaic", amount: "10", contact: "2,5" },
  ]);
  assert.deepEqual(hops.map((hop) => hop.contactDays), [null, null, 2.5]);
  const schedule = buildDryHopSchedule(hops, "2026-12-28");
  assert.deepEqual(schedule.days.map((day) => [day.date, day.hops.length]), [["2026-12-28", 3]]);
  assert.equal(schedule.endDate, "2026-12-31");
  assert.equal(buildDryHopSchedule(hops.slice(0, 2), "2026-12-28").endDate, null);
});

test("only real calendar dates are accepted", () => {
  assert.equal(isCalendarDate("2026-12-28"), true);
  for (const value of ["2026-02-30", "28.12.2026", "", null, undefined, 5]) {
    assert.equal(isCalendarDate(value), false);
  }
});

test("a day counts as added once all its hops are checked off, whatever their amounts", () => {
  const [mosaic, citra, galaxy] = parseDryHops("Beer", batch.dry_hops);
  const added = (keys, dry_hops = batch.dry_hops) =>
    dryHopCalendarEntries({
      ...batch,
      dry_hops,
      dry_hops_added: Object.fromEntries(keys.map((key) => [key, "2026-12-28T10:00:00Z"])),
    }).map((entry) => entry.added);
  assert.deepEqual(added([citra.key, mosaic.key]), [true, false, false]);
  assert.deepEqual(
    added([mosaic.key, galaxy.key], batch.dry_hops.map((hop) => ({ ...hop, amount: "99" }))),
    [false, true, false]
  );
});

test("identical additions are checked off separately", () => {
  const hop = { name: "Citra", amount: "50", contact: "3" };
  assert.equal(new Set(parseDryHops("Beer", [hop, hop]).map(({ key }) => key)).size, 2);
});
