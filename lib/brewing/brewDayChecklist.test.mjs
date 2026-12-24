import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDefaultChecklistState,
  defaultTimerMinutes,
  filterChecklistForSteps,
  getBrewDayQuest,
  getBrewDaySteps,
  hopAdditionsDue,
  isParticipantOnline,
  parseChecklistState,
  parseTimerStart,
  questItemIds,
  stepAdditions,
  withoutSkippedWhirlpool,
} from "./brewDayChecklist.ts";

test("shared Brew Day quests add boil hop additions and stretch the boil to the longest hop", () => {
  const quest = getBrewDayQuest({
    type: "Beer",
    ingredients: { beer_subtype: "all_grain" },
    boil_time: null,
    hops: [
      { name: "Amarillo", time: "1", amount: "4.3", addition_type: "boil" },
      { name: "Saaz", time: "75", amount: "19.4", addition_type: "boil" },
      { name: "Citra", time: "20", amount: "30", addition_type: "whirlpool" },
      { name: "Broken", time: "soon", amount: "1" },
    ],
  });
  assert.deepEqual(quest.hopAdditions.map((hop) => [hop.id, hop.minutes]), [["hop-1", 75], ["hop-0", 1]]);
  assert.equal(quest.boilMinutes, 75);
  assert.ok(questItemIds(quest).includes("mash"));
  assert.ok(questItemIds(quest).includes("hop-1"));
});

test("shared Brew Day quests skip hop additions when the process has no boil", () => {
  const quest = getBrewDayQuest({
    type: "Beer",
    ingredients: { beer_subtype: "fresh_wort_kit" },
    hops: [{ name: "Saaz", time: "60", amount: "10", addition_type: "boil" }],
  });
  assert.deepEqual(quest.hopAdditions, []);
  assert.equal(parseTimerStart(quest, "boil", 60), null);
  assert.deepEqual(parseTimerStart(quest, "custom", 5), { timerId: "custom", minutes: 5 });
});

test("timed recipe additives join the boil schedule and the rest stay as a reference by stage", () => {
  const additives = "Irish moss at 15 min.: 4.34 g\nApricot Puree in secondary.: 350 g\nDextrose: 0.087 kg";
  const beer = getBrewDayQuest({
    type: "Beer",
    ingredients: { beer_subtype: "all_grain" },
    boil_time: "60",
    hops: [{ name: "Saaz", time: "60", amount: "19", addition_type: "boil" }],
    additives,
  });
  assert.deepEqual(
    beer.hopAdditions.map((item) => [item.id, item.kind, item.name, item.amount, item.minutes]),
    [["hop-0", "hop", "Saaz", "19", 60], ["additive-0", "additive", "Irish moss", "4.34 g", 15]]
  );
  assert.deepEqual(
    beer.additions.map((item) => [item.name, item.amount, item.stage]),
    [["Apricot Puree in secondary", "350 g", "secondary"], ["Dextrose", "0.087 kg", "brew_day"]]
  );
  assert.ok(questItemIds(beer).includes("additive-0"));
  assert.ok(!questItemIds(beer).includes("additive-2"));

  const mead = getBrewDayQuest({ type: "Mead", additives });
  assert.deepEqual(mead.hopAdditions, []);
  assert.equal(mead.additions[0].name, "Irish moss (15 min)");
  assert.equal(mead.additions.length, 3);
});

test("shared timers only accept known timed steps and whole minutes within the limit", () => {
  const quest = getBrewDayQuest({ type: "Beer", ingredients: { beer_subtype: "all_grain" } });
  assert.deepEqual(parseTimerStart(quest, "mash", 45), { timerId: "mash", minutes: 45 });
  assert.equal(parseTimerStart(quest, "pitch", 10), null);
  assert.equal(parseTimerStart(quest, "mash", 0), null);
  assert.equal(parseTimerStart(quest, "mash", 1.5), null);
  assert.equal(parseTimerStart(quest, "mash", 481), null);
});

test("hop additions become due as the shared boil timer counts down", () => {
  const hops = [
    { id: "hop-0", name: "Saaz", amount: "19", minutes: 60 },
    { id: "hop-1", name: "Saaz", amount: "13", minutes: 15 },
  ];
  const early = hopAdditionsDue(hops, 59 * 60_000);
  assert.deepEqual(early.due.map((hop) => hop.id), ["hop-0"]);
  assert.equal(early.next?.id, "hop-1");
  assert.deepEqual(hopAdditionsDue(hops, 15 * 60_000).due.map((hop) => hop.id), ["hop-0", "hop-1"]);
});

test("participants count as online only after a recent heartbeat", () => {
  const now = Date.parse("2026-12-16T20:00:00.000Z");
  assert.equal(isParticipantOnline("2026-12-16T19:59:50.000Z", now), true);
  assert.equal(isParticipantOnline("2026-12-16T19:59:30.000Z", now), false);
  assert.equal(isParticipantOnline(null, now), false);
});

test("all-grain beer keeps its mash, sparge, and boil timers", () => {
  const steps = getBrewDaySteps("Beer", "all_grain");
  assert.equal(steps.find((step) => step.id === "mash")?.timerMinutes, 60);
  assert.equal(steps.find((step) => step.id === "sparge")?.timerMinutes, 15);
  assert.equal(steps.find((step) => step.id === "boil")?.timerMinutes, 60);
  assert.equal(steps.find((step) => step.id === "chill")?.timerMinutes, 20);
});

test("fresh wort and malt extract kits do not show a boil step or any timers", () => {
  const freshWortSteps = getBrewDaySteps("Beer", "fresh_wort_kit");
  const maltExtractSteps = getBrewDaySteps("Beer", "malt_extract_kit");

  assert.ok(freshWortSteps.some((step) => step.id === "prepare-wort"));
  assert.ok(maltExtractSteps.some((step) => step.id === "prepare-wort"));
  assert.equal(freshWortSteps.some((step) => step.id === "boil"), false);
  assert.equal(maltExtractSteps.some((step) => step.id === "boil"), false);
  assert.equal(freshWortSteps.some((step) => step.id === "chill"), false);
  assert.equal(maltExtractSteps.some((step) => step.id === "chill"), false);
  assert.equal(freshWortSteps.some((step) => step.timerMinutes !== undefined), false);
  assert.equal(maltExtractSteps.some((step) => step.timerMinutes !== undefined), false);
});

test("saved timers are removed only when their step is no longer timed", () => {
  const state = {
    ...createDefaultChecklistState(),
    completed: ["prepare", "boil", "chill"],
    timer: { stepId: "chill", endsAt: null, remainingMs: 120000 },
  };
  for (const subtype of ["fresh_wort_kit", "malt_extract_kit"]) {
    const filtered = filterChecklistForSteps(state, getBrewDaySteps("Beer", subtype));
    assert.deepEqual(filtered.completed, ["prepare"]);
    assert.equal(filtered.timer, null);
    assert.deepEqual(filtered.durations, state.durations);
  }
  const allGrain = filterChecklistForSteps(state, getBrewDaySteps("Beer", "all_grain"));
  assert.deepEqual(allGrain.completed, state.completed);
  assert.deepEqual(allGrain.timer, state.timer);
});

test("whirlpool hops get their own step and timer between the boil and chilling", () => {
  const quest = getBrewDayQuest({
    type: "Beer",
    ingredients: { beer_subtype: "all_grain" },
    hops: [
      { name: "Saaz", time: "60", amount: "10", addition_type: "boil" },
      { name: "Mosaic", time: "10", amount: "20", addition_type: "whirlpool", temperature: "" },
      { name: "Citra", time: "25", amount: "30", addition_type: "whirlpool", temperature: "80" },
    ],
  });
  const ids = quest.steps.map((step) => step.id);
  assert.deepEqual(ids.slice(ids.indexOf("boil"), ids.indexOf("chill") + 1), ["boil", "whirlpool", "chill"]);
  assert.deepEqual(stepAdditions(quest, "boil").map((hop) => hop.name), ["Saaz"]);
  assert.deepEqual(stepAdditions(quest, "whirlpool").map((hop) => [hop.id, hop.minutes, hop.temperatureC]), [["hop-2", 25, 80], ["hop-1", 10, undefined]]);
  assert.deepEqual(stepAdditions(quest, null), []);
  assert.ok(questItemIds(quest).includes("hop-2"));
  assert.equal(quest.boilMinutes, 60);
  assert.equal(defaultTimerMinutes(quest, "whirlpool"), 25);
  assert.deepEqual(parseTimerStart(quest, "whirlpool", 25), { timerId: "whirlpool", minutes: 25 });
  assert.equal(defaultTimerMinutes(getBrewDayQuest({ type: "Beer" }), "whirlpool"), 15);

  const finished = questItemIds(withoutSkippedWhirlpool(quest));
  assert.ok(!finished.includes("whirlpool") && !finished.includes("hop-2") && finished.includes("chill"));
});

test("braggot adds honey after chilling and before pitching", () => {
  const ids = getBrewDaySteps("Braggot").map((step) => step.id);
  assert.deepEqual(ids.slice(4), ["boil", "whirlpool", "chill", "add-honey", "pitch", "finish"]);
});

test("checklists saved before the whirlpool step still load", () => {
  const saved = { version: 1, ...createDefaultChecklistState(75) };
  delete saved.durations.whirlpool;
  assert.deepEqual(parseChecklistState(saved).durations, { mash: 60, sparge: 15, boil: 75, whirlpool: 15, chill: 20 });
  delete saved.durations.chill;
  assert.throws(() => parseChecklistState(saved));
});
