import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const root = new URL("../../", import.meta.url);
const loaded = new Map();

// Loads the TypeScript modules together with their "@/" imports.
function load(path) {
  if (loaded.has(path)) return loaded.get(path);
  const exports = {};
  loaded.set(path, exports);
  const file = new URL(`${path}.ts`, root);
  assert.ok(existsSync(file), path);
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", code)(exports, (name) => load(name.replace("@/", "")));
  return exports;
}

const { allocatePlans, isCalendarDate, withPlanReservations } = load("lib/brewing/plannedBrews");
const { parseBatchVolume, scaleRecipe } = load("lib/recipes/scaleRecipe");
const { availableStock } = load("lib/inventory/dryHopStock");
const { subtractInventory } = load("lib/inventory/shoppingList");
const { findInventoryTarget } = load("lib/inventory/boughtItem");

const ale = {
  id: "ale", name: "Ale", type: "Beer", volume: 20, yeast: "US-05", yeast_package_count: 1,
  malts: [{ name: "Pale", amount: "4", unit: "kg", ebc: "5" }],
  hops: [{ name: "Citra", amount: "20", alpha: "12", time: "60" }],
  dry_hops: [{ name: "Citra", amount: "50", contact: "5", alpha: "12", year: "2025" }],
  additives: "Irish moss: 5 g\nWater: 10 l",
};
const item = (id, name, amount, unit, category, extra = {}) => ({ id, name, amount, unit, category, subcategory: null, minimum_amount: 0, ...extra });
const plan = (id, date, volume = 20, recipe = ale) =>
  ({ id, recipe_id: recipe.id, planned_date: date, volume_l: volume, kar_id: null, created_at: "2026-12-25", recipe });
const stock = [
  item("pale", "Pale", 5, "kg", "malts"),
  item("citra", "Citra", 100, "g", "hops", { reserved: { amount: 10, batches: [{ id: "b", name: "B", amount: 10 }] } }),
  item("us05", "US-05", 3, "pcs", "yeast"),
];

test("a planned brew reserves its ingredients and tells what is missing", () => {
  const { stock: needs } = allocatePlans([plan("a", "2027-01-03")], stock);
  assert.deepEqual(needs.get("a"), {
    needs: [
      { name: "Pale", amount: 4, unit: "kg", missing: 0 },
      { name: "Citra", amount: 70, unit: "g", missing: 0 },
      { name: "Irish moss", amount: 5, unit: "g", missing: 5 },
      { name: "US-05", amount: 1, unit: "pcs", missing: 0 },
    ],
    unclear: [],
  });
});

test("the first date gets the stock first, also when it was planned last", () => {
  const plans = [plan("later", "2027-01-10"), plan("first", "2027-01-03")];
  const { stock: needs } = allocatePlans(plans, stock);
  const missing = (id) => Object.fromEntries(needs.get(id).needs.map((need) => [need.name, need.missing]));
  assert.deepEqual(missing("first"), { Pale: 0, Citra: 0, "Irish moss": 5, "US-05": 0 });
  assert.deepEqual(missing("later"), { Pale: 3, Citra: 50, "Irish moss": 5, "US-05": 0 });

  const items = withPlanReservations(stock, plans);
  assert.deepEqual(items.map(availableStock), [0, 0, 1]);
  assert.equal(items[1].reserved.amount, 100);
  assert.equal(items[1].reserved.batches.length, 1);
  assert.deepEqual(items[1].reserved.plans.map(({ id, amount }) => [id, amount]), [["first", 70], ["later", 20]]);
});

test("a brew that is started can use its own share, but not that of the brews before it", () => {
  const plans = [plan("first", "2027-01-03"), plan("later", "2027-01-10")];
  assert.deepEqual(withPlanReservations(stock, plans, "first").map(availableStock), [5, 90, 3]);
  assert.deepEqual(withPlanReservations(stock, plans, "later").map(availableStock), [1, 20, 2]);
});

test("the ingredients follow the planned volume", () => {
  const scaled = scaleRecipe(ale, 30);
  assert.deepEqual([scaled.volume, scaled.malts[0].amount, scaled.hops[0].amount, scaled.dry_hops[0].amount], [30, "6", "30", "75"]);
  assert.equal(scaled.additives, ale.additives);
  assert.equal(scaleRecipe(ale, 20), ale);
  assert.equal(ale.malts[0].amount, "4");
  const mead = scaleRecipe({
    type: "Mead", volume: 10, honey_amount: 3.5, fruits: [{ name: "Cherry", amount: "1,5", unit: "kg" }, { name: "Lime", amount: "" }],
    secondary_additions: JSON.stringify({ version: 1, additives: [{ name: "Tannin", amount: "2", unit: "g" }], fruits: [{ name: "Plum", amount: "1", unit: "kg" }] }),
  }, 5);
  assert.deepEqual([mead.honey_amount, mead.fruits.map((fruit) => fruit.amount)], [1.75, ["0.75", ""]]);
  const secondary = JSON.parse(mead.secondary_additions);
  assert.deepEqual([secondary.fruits[0].amount, secondary.additives[0].amount], ["0.5", "2"]);
  const other = scaleRecipe({ type: "Other", volume: 2, ingredients: { other_style: "Kombucha", items: [{ name: "Tea", amount: 10, unit: "g" }] } }, 4);
  assert.deepEqual(other.ingredients, { other_style: "Kombucha", items: [{ name: "Tea", amount: 20, unit: "g" }] });
  assert.equal(scaleRecipe({ type: "Beer", volume: null, malts: [{ amount: "4" }] }, 10).malts[0].amount, "4");
});

test("only a usable volume scales a recipe", () => {
  assert.deepEqual(["10", "12.5", 100000].map(parseBatchVolume), [10, 12.5, 100000]);
  for (const value of ["", "0", "-5", "abc", "100001", "Infinity", null, undefined, [10]]) assert.equal(parseBatchVolume(value), null);
});

test("what cannot be compared is left to the brewer", () => {
  const { stock: needs, reserved } = allocatePlans([plan("a", "2027-01-03")], [
    item("one", "Pale", 5, "kg", "malts"),
    item("two", "pale", 5, "kg", "malts"),
    item("yeast", "US-05", 11, "g", "yeast"),
    item("citra", "Citra", 2, "l", "hops"),
  ]);
  assert.deepEqual(needs.get("a").unclear, ["Pale", "Citra", "US-05"]);
  assert.equal(reserved.size, 0);
});

test("dates are real calendar dates", () => {
  assert.deepEqual(["2027-02-28", "2027-02-30", "2027-1-1", null].map(isCalendarDate), [true, false, false, false]);
});

test("only the planned recipe counts on its reserved stock in the shopping list", () => {
  const need = (id, recipe_id) => ({ id, recipe_id, name: "Pale", amount: 4, unit: "kg" });
  const result = subtractInventory([need("other", "stout"), need("own", "ale")], [
    { ...item("pale", "Pale", 1, "kg", "malts"), reservedFor: { ale: 4 } },
  ]);
  assert.deepEqual([result.get("other"), result.get("own")], [{ toBuy: 3, inStock: 1 }, { toBuy: 0, inStock: 4 }]);
});

test("a bought item goes to the item with its name, in the unit of that item", () => {
  const bought = (name, unit, recipe_id = null) => ({ name, unit, recipe_id });
  assert.deepEqual(findInventoryTarget(bought("pale ", "g"), 2500, stock, []), { itemId: "pale", amount: 2.5 });
  assert.equal(findInventoryTarget(bought("Pale", ""), 2, stock, []), null);
  assert.equal(findInventoryTarget(bought("Pale", "l"), 2, stock, []), null);
  assert.equal(findInventoryTarget(bought("Pale", "kg"), 0, stock, []), null);
  assert.equal(findInventoryTarget(bought("Pale", "kg"), 1, [...stock, item("x", "Pale", 1, "kg", "hops")], []), null);
});

test("a new item is described by the recipe, and otherwise the brewer is asked", () => {
  assert.deepEqual(findInventoryTarget({ name: "Citra", unit: "g", recipe_id: null }, 70, [], [ale]), {
    amount: 70,
    newItem: { name: "Citra", unit: "g", category: "hops", subcategory: "", alpha_acid: "12", ebc: "", hop_year: "2025" },
  });
  assert.equal(findInventoryTarget({ name: "Star San", unit: "l", recipe_id: null }, 1, [], [ale]), null);
  assert.equal(findInventoryTarget({ name: "Pale", unit: "kg", recipe_id: null }, 4, [], [{ ...ale, malts: [{ name: "Pale", amount: "4" }] }]), null);
});
