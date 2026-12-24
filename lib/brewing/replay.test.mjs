import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const ts = createRequire(import.meta.url)("typescript");
function load(name) {
  const exports = {};
  const source = readFileSync(new URL(`./${name}.ts`, import.meta.url), "utf8");
  new Function("exports", "require", ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, (path) => load(path.split("/").pop()));
  return exports;
}
const { buildPacing, buildReplay, indexAt, phaseAt, thinRows } = load("replay");

const NOW = new Date("2026-12-24T20:00:00").getTime();
const at = (text) => new Date(text).toISOString();
const batch = (changes = {}) => ({
  type: "Beer", status: "Aktiv", startdato: "2026-12-01", created_at: at("2026-12-01T18:00:00"),
  og: 1.05, fg: null, abv: null, volume_l: 20, secondary_startdate: null, secondary_additions: null,
  secondary_notes: null, conditioning_startdate: null, conditioning_notes: null, dry_hops: null,
  dry_hop_startdate: null, dry_hops_added: null, cold_crash: null, split_at: null, split_parent_batch_id: null,
  packaged_at: null, finished_date: null, packaged_volume_l: null, packaging_method: null, finished_notes: null,
  tasting_notes: null, rating: null, ...changes,
});
const data = (changes = {}, rest = {}) => ({
  batch: batch(changes), readings: [], temperatures: [], notes: [], shared: [], conditioning: [], tastings: [], ...rest,
});
const reading = (sg, time, manual = true) => ({ sg, temperatureC: null, at: at(time), manual });
const kinds = (replay) => replay.moments.map((moment) => moment.kind);
const finished = { status: "finished", finished_date: at("2026-12-20T18:00:00"), packaged_at: at("2026-12-20T18:00:00") };

test("every type of batch plays from the brew day to packaging", () => {
  for (const type of ["Beer", "Mead", "Cider", "Wine", "Hard Seltzer", "Seltzer", "Braggot", "Other", null]) {
    for (const status of ["finished", "Avsluttet", "ferdig"]) {
      const replay = buildReplay(data({ ...finished, type, status }), NOW);
      assert.deepEqual(kinds(replay), ["brew_day", "packaged"], `${type} ${status}`);
      assert.equal(replay.end, Date.parse(finished.finished_date));
      const pacing = buildPacing(replay);
      assert.equal(pacing.timeAt(0), replay.start);
      assert.equal(pacing.timeAt(pacing.duration), replay.end);
    }
  }
});

test("an active batch plays until now, also on its first day", () => {
  const replay = buildReplay(data(), NOW);
  assert.deepEqual(kinds(replay), ["brew_day"]);
  assert.equal(replay.end, NOW);
  const today = buildReplay(data({ startdato: "2026-12-24" }), NOW);
  assert.ok(today.end > today.start);
  assert.ok(buildPacing(today).duration >= 9);
  const tomorrow = buildReplay(data({ startdato: "2026-12-25" }), NOW);
  assert.ok(tomorrow.end > tomorrow.start);
});

test("the original gravity is not repeated and readings before the start belong to it", () => {
  const replay = buildReplay(data({}, {
    readings: [reading(1.05, "2026-12-01T00:00:00Z"), reading(1.04, "2026-11-30T12:00:00"), reading(1.02, "2026-12-05T12:00:00")],
  }), NOW);
  assert.deepEqual(kinds(replay), ["brew_day", "gravity", "gravity"]);
  assert.equal(replay.moments[1].time, replay.start);
});

test("device readings give one moment when fermentation starts, not one each", () => {
  const readings = Array.from({ length: 50 }, (_, hour) =>
    reading(1.05 - hour * 0.0005, `2026-12-02T${String(hour % 24).padStart(2, "0")}:00:00`, false));
  const replay = buildReplay(data({}, { readings }), NOW);
  assert.deepEqual(kinds(replay), ["brew_day", "fermenting"]);
  assert.ok(1.05 - replay.moments[1].sg >= 0.003 - 1e-9);
});

test("dry hops are for beer, and only those that went in", () => {
  const plan = {
    dry_hop_startdate: "2026-12-10",
    dry_hops: [{ name: "Citra", amount: "50", contact: "6" }, { name: "Mosaic", amount: "30", contact: "3" }],
  };
  const active = buildReplay(data({ ...plan, dry_hops_added: { "citra|6|1": at("2026-12-11T10:00:00") } }), NOW);
  assert.deepEqual(active.moments[1].hops, [{ name: "Citra", amount: 50 }]);
  assert.equal(new Date(active.moments[1].time).getDate(), 10);
  assert.equal(active.moments.length, 2);
  assert.deepEqual(kinds(buildReplay(data({ ...plan, ...finished }), NOW)), ["brew_day", "dry_hop", "dry_hop", "packaged"]);
  assert.deepEqual(kinds(buildReplay(data({ ...plan, ...finished, type: "Mead" }), NOW)), ["brew_day", "packaged"]);
});

test("a planned cold crash is left out until it starts and when the batch was finished before it", () => {
  const crash = (startDate, doneDate = null) => ({ cold_crash: { startDate, days: 2, temperature: 2, doneDate } });
  assert.deepEqual(kinds(buildReplay(data(crash("2026-12-28")), NOW)), ["brew_day"]);
  assert.deepEqual(kinds(buildReplay(data(crash("2026-12-20", "2026-12-22")), NOW)), ["brew_day", "cold_crash", "cold_crash_done"]);
  assert.deepEqual(kinds(buildReplay(data({ ...crash("2026-12-22"), ...finished }), NOW)), ["brew_day", "packaged"]);
});

test("secondary, conditioning and later tastings come in order and set the phase", () => {
  const input = data({
    ...finished, type: "Mead", secondary_startdate: at("2026-12-08T10:00:00"), conditioning_startdate: at("2026-12-12T00:00:00"),
  }, {
    conditioning: [{ id: "a", type: "rack", notes: null, at: at("2026-12-13T10:00:00") }],
    tastings: [{ id: "t", notes: "Dry", at: "2026-12-23" }],
  });
  const replay = buildReplay(input, NOW);
  assert.deepEqual(kinds(replay), ["brew_day", "secondary", "conditioning", "conditioning_entry", "packaged", "tasting"]);
  assert.equal(replay.end, replay.moments[5].time);
  assert.deepEqual(replay.moments.map((moment) => phaseAt(input.batch, moment.time)),
    ["primary", "secondary", "conditioning", "conditioning", "finished", "finished"]);
});

test("a split batch ends at the split, and its portions say where they came from", () => {
  const split = buildReplay(data({ status: "split", split_at: at("2026-12-10T12:00:00") }), NOW);
  assert.deepEqual(kinds(split), ["brew_day", "split"]);
  assert.equal(split.end, split.moments[1].time);
  const portion = buildReplay(data({ split_parent_batch_id: "parent", created_at: at("2026-12-10T12:00:00") }), NOW);
  assert.deepEqual(kinds(portion), ["brew_day", "split_from"]);
});

test("the pace fits any batch, stops at moments and never goes back", () => {
  const notes = (count) => Array.from({ length: count }, (_, index) => ({
    id: String(index), note: "Text", imageUrl: null, at: new Date(NOW - (count - index) * 3_600_000).toISOString(),
  }));
  for (const [changes, count] of [[{}, 0], [{}, 5], [{}, 300], [{ startdato: "2024-01-01" }, 20]]) {
    const replay = buildReplay(data(changes, { notes: notes(count) }), NOW);
    const pacing = buildPacing(replay);
    assert.ok(pacing.duration >= 9 && pacing.duration <= 60.1, `${count}: ${pacing.duration}`);
    let previous = -Infinity;
    for (let step = 0; step <= 500; step += 1) {
      const time = pacing.timeAt((pacing.duration * step) / 500);
      assert.ok(time >= previous && time <= replay.end);
      previous = time;
    }
    replay.moments.forEach((moment, index) => {
      assert.ok(Math.abs(pacing.timeAt(pacing.starts[index]) - moment.time) < 1);
      assert.equal(indexAt(pacing.starts, pacing.starts[index]), index);
    });
  }
});

test("long series are thinned evenly and keep the first, the last and what must stay", () => {
  const rows = Array.from({ length: 5000 }, (_, index) => index);
  const thinned = thinRows(rows, 600, (row) => row === 1234);
  assert.ok(thinned.length <= 601 && thinned.includes(0) && thinned.includes(4999) && thinned.includes(1234));
  assert.equal(thinRows(rows.slice(0, 10), 600).length, 10);
});
