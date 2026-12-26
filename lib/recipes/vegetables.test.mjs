import assert from "node:assert/strict";
import test from "node:test";
import "../testing/alias.mjs";

const { phNote, phReadings, readVegetableForm, saltNeeded, vegetableIngredients, vegetablePlan } = await import("./vegetables.ts");
const { scaleRecipe } = await import("./scaleRecipe.ts");
const { ingredientGroups } = await import("../brewing/printSheet.ts");
const { getBrewDayQuest } = await import("../brewing/brewDayChecklist.ts");
const { recipeCsvRowToInsert } = await import("./recipeCsv.ts");

const t = (key) => key;
const cabbage = [{ name: "Cabbage", amount: "1900", unit: "g" }, { name: "Carrot", amount: "100", unit: "g" }];
const kraut = { type: "Vegetables", name: "Kraut", volume: 3, ingredients: cabbage, brew_process: { salt_method: "dry", salt_percent: 2, days: 21, temperature: 18 } };
const pickles = { ...kraut, brew_process: { salt_method: "brine", salt_percent: 3, water: 1 } };

test("the salt is worked out from the vegetables and the water together", () => {
  assert.equal(saltNeeded(kraut.ingredients, kraut.brew_process).salt, 40);
  assert.equal(saltNeeded(pickles.ingredients, pickles.brew_process).salt, 90);
  assert.equal(saltNeeded(cabbage, { salt_method: "dry", salt_percent: 2, water: 0.5 }).salt, 50);
  assert.equal(saltNeeded([], kraut.brew_process).salt, null);
  assert.equal(saltNeeded(cabbage, null).salt, null);
});

test("a form with broken or impossible values never saves them", () => {
  for (const broken of [null, "", "{", "[]", 5]) {
    assert.deepEqual(readVegetableForm(broken).ingredients, []);
    assert.equal(readVegetableForm(broken).brew_process.salt_method, "dry");
  }
  const { ingredients, brew_process } = readVegetableForm(JSON.stringify({
    ingredients: [{ name: " Beets ", amount: "1,5" }, { name: "", amount: "" }, { name: "Dill", amount: "-3" }, null],
    process: { salt_method: "brine", salt_percent: "90", water: "0,8", days: "x", target_ph: "3.8" },
  }));
  assert.deepEqual(ingredients, [{ name: "Beets", amount: "1.5", unit: "g" }, { name: "Dill", amount: "", unit: "g" }]);
  assert.deepEqual(brew_process, { salt_method: "brine", salt_percent: null, total_weight: null, water: 0.8, temperature: null, days: null, target_ph: 3.8 });
});

test("another volume scales the vegetables and the water, never the salt percentage", () => {
  const scaled = scaleRecipe(pickles, 6);
  assert.deepEqual(scaled.ingredients.map((row) => row.amount), ["3800", "200"]);
  assert.equal(scaled.brew_process.water, 2);
  assert.equal(scaled.brew_process.salt_percent, 3);
  assert.equal(saltNeeded(scaled.ingredients, scaled.brew_process).salt, 180);
});

test("the vegetables can be weighed together", () => {
  const saved = readVegetableForm(JSON.stringify({
    ingredients: [{ name: "Cabbage", amount: "900" }, { name: "Carrot", amount: "" }, { name: "", amount: "50" }],
    process: { salt_method: "brine", salt_percent: 2, total_weight: "2000", water: "1" },
  }));
  assert.deepEqual(saved.ingredients.map((row) => [row.name, row.amount]), [["Cabbage", ""], ["Carrot", ""]]);
  assert.equal(saltNeeded(saved.ingredients, saved.brew_process).salt, 60);
  const scaled = scaleRecipe({ ...kraut, ...saved }, 6);
  assert.equal(scaled.brew_process.total_weight, 4000);
  assert.deepEqual(scaled.ingredients.map((row) => row.name), ["Cabbage", "Carrot"]);
  assert.equal(saltNeeded(scaled.ingredients, scaled.brew_process).salt, 120);
  assert.deepEqual(vegetableIngredients(saved, "metric", t).map((row) => row.name),
    ["Cabbage", "Carrot", "Combined weight", "Water", "Salt without iodine"]);
});

test("recipes, printed sheets and the checklist show vegetables", () => {
  assert.deepEqual(vegetableIngredients(kraut, "metric", t).map((row) => row.name), ["Cabbage", "Carrot", "Salt without iodine"]);
  assert.equal(ingredientGroups(pickles, "metric", t)[0].rows.length, 4);
  assert.deepEqual(vegetablePlan(kraut, "metric", t).map(([label]) => label), ["Salting method", "Salt", "Temperature", "Fermentation time"]);
  const steps = getBrewDayQuest(kraut).steps.map((step) => step.id);
  assert.ok(steps.includes("salt") && !steps.includes("record-gravity"));
});

test("a CSV file keeps the salt", () => {
  const saved = recipeCsvRowToInsert({ name: "Kraut", type: "Vegetables", volume: "3", ingredients: JSON.stringify(cabbage), brew_process: JSON.stringify(kraut.brew_process) }, "user");
  assert.deepEqual(saved.ingredients, cabbage);
  assert.equal(saved.brew_process.salt_percent, 2);
});

test("pH readings are found among the notes, oldest first", () => {
  const notes = [
    { id: "3", note: phNote(3.8, null, ""), created_at: "2026-12-20T10:00:00Z" },
    { id: "2", note: phNote(4.5, 19, "Sour, still crunchy"), created_at: "2026-12-10T10:00:00Z" },
    { id: "1", note: "The pH 4 paper is empty", created_at: "2026-12-01T10:00:00Z" },
    { id: "0", note: null, created_at: "2026-12-01T10:00:00Z" },
    { id: "x", note: "pH 45", created_at: "2026-12-01T10:00:00Z" },
  ];
  assert.deepEqual(phReadings(notes).map(({ id, ph }) => [id, ph]), [["2", 4.5], ["3", 3.8]]);
});
