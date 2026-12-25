import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("../../", import.meta.url);
const loaded = new Map();
function load(path) {
  if (loaded.has(path)) return loaded.get(path);
  const loadedModule = { exports: {} };
  loaded.set(path, loadedModule.exports);
  const file = new URL(`${path}.ts`, root);
  assert.ok(existsSync(file), path);
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", "module", code)(loadedModule.exports, (name) => load(name.replace("@/", "")), loadedModule);
  loaded.set(path, loadedModule.exports);
  return loadedModule.exports;
}
const { readYeasts, yeastListColumn, totalYeastPackages, yeastFormRows } = load("lib/recipes/yeasts");
const { getSavedRecipeShoppingRequirements, recipeRequirementsFromSavedRecipe } = load("lib/inventory/recipeInventory");
const { convertIngredientAmount } = load("lib/inventory/convertIngredientAmount");
const { allocatePlans } = load("lib/brewing/plannedBrews");
const two = [{ name: "US-05", count: 2 }, { name: "S-04", count: 1 }];

test("one yeast is read from the text, as before", () => {
  assert.deepEqual(readYeasts({ yeast: "US-05", yeast_package_count: 2 }), [{ name: "US-05", count: 2 }]);
  assert.deepEqual(readYeasts({ yeast: " ", yeasts: two }), []);
  assert.deepEqual(yeastListColumn("US-05", JSON.stringify([two[0], { name: " ", count: null }])), {});
});

test("several yeasts keep their own number of packages", () => {
  assert.deepEqual(readYeasts({ yeast: "US-05, S-04", yeast_package_count: 3, yeasts: two }), two);
  assert.deepEqual(yeastListColumn("US-05, S-04", JSON.stringify(two)), { yeasts: two });
  assert.equal(totalYeastPackages(two), 3);
  assert.equal(totalYeastPackages([...two, { name: "Kveik", count: null }]), null);
  assert.equal(totalYeastPackages([]), null);
});

test("a list that no longer fits the text is ignored", () => {
  assert.deepEqual(readYeasts({ yeast: "Kveik", yeast_package_count: 1, yeasts: two }), [{ name: "Kveik", count: 1 }]);
  assert.deepEqual(yeastListColumn("Kveik", "not json"), {});
  assert.deepEqual(yeastListColumn("A, B", JSON.stringify([{ name: "A", count: -1, evil: 1 }, { name: "B", count: 1.5 }])), {
    yeasts: [{ name: "A", count: null }, { name: "B", count: null }],
  });
});

test("the inventory finds every yeast, and an empty row in the form does not move the others", () => {
  const recipe = { type: "Beer", yeast: "US-05, S-04", yeasts: two, volume: 20 };
  assert.deepEqual(recipeRequirementsFromSavedRecipe(recipe).map((item) => [item.selectionKey, item.name]), [["yeast", "US-05"], ["yeast:1", "S-04"]]);
  assert.deepEqual(yeastFormRows("S-04", JSON.stringify([{ name: "", count: null }, two[1]])).map((row) => row.name), ["", "S-04"]);
  const plan = { id: "p", recipe_id: "r", planned_date: "2027-01-01", created_at: "2026-12-25", volume_l: 20, kar_id: null, recipe };
  const items = [{ id: "i", name: "US-05", amount: 1, unit: "pcs", category: "yeast", subcategory: null }];
  assert.deepEqual(allocatePlans([plan], items).stock.get("p").needs.map((need) => [need.name, need.amount, need.missing]), [["US-05", 2, 1], ["S-04", 1, 1]]);
});

test("the shopping list gets the number of packages, also for one yeast", () => {
  const list = (recipe) => getSavedRecipeShoppingRequirements({ type: "Beer", volume: 20, ...recipe }, []).map((item) => [item.name, item.amount, item.unit]);
  assert.deepEqual(list({ yeast: "US-05, S-04", yeasts: two }), [["US-05", 2, "pcs"], ["S-04", 1, "pcs"]]);
  assert.deepEqual(list({ yeast: "Kveik", yeast_package_count: 3 }), [["Kveik", 3, "pcs"]]);
  assert.deepEqual(list({ yeast: "Kveik" }), [["Kveik", null, ""]]);
});

test("packages are pieces in both languages, but never grams", () => {
  for (const unit of ["pcs", "stk", "Stk.", "pakker", "packs"]) assert.equal(convertIngredientAmount(2, "pcs", unit), 2, unit);
  for (const unit of ["g", "ml"]) assert.equal(convertIngredientAmount(2, "pcs", unit), null, unit);
});
