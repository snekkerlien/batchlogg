import assert from "node:assert/strict";
import test from "node:test";
import "../testing/alias.mjs";

const { brewProcessGroups, brewProcessValue, brewStepTargets, readBrewProcess, scaleBrewProcess } = await import("./brewProcess.ts");
const { parseBeerJson, parseBeerXml, recipeToBeerJson, recipeToBeerXml } = await import("./beerFileFormats.ts");
const { scaleRecipe } = await import("./scaleRecipe.ts");
const { getBrewDayQuest, defaultTimerMinutes } = await import("../brewing/brewDayChecklist.ts");

const t = (key) => key;
const process = {
  mash_steps: [{ name: "Protein rest", temperature: 52, minutes: 15 }, { name: "", temperature: 67, minutes: 60 }],
  mash_water: 15, mash_ph: 5.3, sparge_water: 12, sparge_temperature: 76, efficiency: 72,
  fermentation_steps: [{ temperature: 19, days: 7 }, { temperature: 21, days: 1 }],
  attenuation: null,
  carbonation: 2.4,
};
const recipe = { type: "Beer", name: "Pale", volume: 20, malts: [], hops: [], ingredients: { beer_subtype: "all_grain" }, brew_process: process };

test("reads the form and leaves out empty rows and impossible numbers", () => {
  assert.deepEqual(readBrewProcess(JSON.stringify({
    ...process, mash_ph: "5,3", carbonation: "2.4",
    mash_steps: [...process.mash_steps, { name: "Only a name", temperature: "", minutes: "" }],
  })), process);
  const odd = readBrewProcess({ mash_ph: 20, mash_water: -1, efficiency: "abc", mash_steps: [{ temperature: 500, minutes: 10 }] });
  assert.equal(odd.mash_ph, null);
  assert.equal(odd.mash_water, null);
  assert.equal(odd.efficiency, null);
  assert.deepEqual(odd.mash_steps, [{ name: "", temperature: null, minutes: 10 }]);
});

test("nothing is saved when nothing is filled in", () => {
  for (const empty of [null, undefined, "", "{", "[]", JSON.stringify({ mash_water: "", mash_steps: [{ name: "", temperature: "", minutes: "" }] })]) {
    assert.equal(brewProcessValue(empty), null);
  }
});

test("only the water follows the volume", () => {
  assert.deepEqual(scaleBrewProcess(process, 0.5), { ...process, mash_water: 7.5, sparge_water: 6 });
  assert.equal(scaleRecipe(recipe, 40).brew_process.mash_water, 30);
  assert.equal("brew_process" in scaleRecipe({ type: "Beer", volume: 20 }, 40), false);
});

test("shows the process in the reader's units", () => {
  const [mash, fermentation] = brewProcessGroups(process, "metric", t);
  assert.deepEqual(mash.rows.map((row) => [row.name, row.amount]), [
    ["Mash water", "15 L"], ["Mash temperature 1", "52 °C · 15 min"], ["Mash temperature 2", "67 °C · 60 min"],
    ["Mash pH", "5.3"], ["Sparge water", "12 L · 76 °C"], ["Brewhouse efficiency", "72%"],
  ]);
  assert.deepEqual(fermentation.rows.map((row) => row.amount), ["19 °C · 7 days", "21 °C · 1 day", "2.4 vol CO₂"]);
  assert.deepEqual(brewStepTargets(process, "sparge", "imperial", t), ["3.17 gal · 169 °F"]);
  assert.deepEqual(brewStepTargets(process, "boil", "metric", t), []);
  assert.deepEqual(brewProcessGroups(null, "metric", t), []);
});

test("the mash timer covers every step", () => {
  assert.equal(defaultTimerMinutes(getBrewDayQuest(recipe), "mash"), 75);
  assert.equal(defaultTimerMinutes(getBrewDayQuest({ type: "Beer" }), "mash"), 60);
});

test("goes through BeerJSON and BeerXML and back", () => {
  assert.deepEqual(parseBeerJson(JSON.stringify(recipeToBeerJson(recipe)))[0].brew_process, process);
  // BeerXML has no field for the amount of sparge water.
  assert.deepEqual(parseBeerXml(recipeToBeerXml(recipe))[0].brew_process,
    { ...process, sparge_water: null });
  const plain = { ...recipe, brew_process: null };
  assert.equal(parseBeerJson(JSON.stringify(recipeToBeerJson(plain)))[0].brew_process, null);
  assert.equal(parseBeerXml(recipeToBeerXml(plain))[0].brew_process, null);
});

test("extract and attenuation follow a recipe through the beer files", () => {
  const recipe = {
    name: "Pale", type: "Beer", volume: 20, yeast: "US-05", ingredients: { beer_subtype: "all_grain" }, brew_process: { attenuation: 81 },
    malts: [{ name: "Pale malt", amount: 5, unit: "kg", ebc: 5, extract: "78.5" }, { name: "Munich", amount: 1, unit: "kg", ebc: 15, extract: "" }],
  };
  const [xml] = parseBeerXml(recipeToBeerXml(recipe));
  assert.deepEqual(xml.malts.map((malt) => malt.extract), [78.5, undefined]);
  assert.equal(xml.brew_process.attenuation, 81);
  const file = recipeToBeerJson(recipe);
  const [json] = parseBeerJson(typeof file === "string" ? file : JSON.stringify(file));
  assert.deepEqual(json.malts.map((malt) => malt.extract), [78.5, undefined]);
  assert.match(JSON.stringify(file), /"potential":\{"value":1\.0368/);
});
