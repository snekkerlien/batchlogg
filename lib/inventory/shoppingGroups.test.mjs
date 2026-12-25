import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = new URL("../../", import.meta.url);
const loaded = new Map();

// Loads the TypeScript modules together with their "@/" imports.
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

const { findItemTypes, groupByType, shoppingListText } = load("lib/inventory/shoppingGroups");
const recipe = {
  type: "Beer",
  ingredients: { beer_subtype: "all_grain" },
  malts: [{ name: "Maris Otter", amount: "4", unit: "kg" }],
  hops: [{ name: "Citra", amount: "30" }],
};

test("items are sorted by type, from the inventory and the recipes", () => {
  const types = findItemTypes([{ name: "Star San", category: "water-chemicals" }], [recipe]);
  const groups = groupByType(["Something", "citra", "Star San", "Maris  Otter"].map((name) => ({ name })), types);
  assert.deepEqual(groups.map((group) => [group.label, group.items[0].name]), [
    ["Malts", "Maris  Otter"], ["Hops", "citra"], ["Chemicals", "Star San"], ["Other", "Something"],
  ]);
});

test("a chosen category goes before the one found by name", () => {
  const groups = groupByType([{ name: "Citra", category: "fruit" }], findItemTypes([], [recipe]));
  assert.deepEqual(groups.map((group) => group.id), ["fruit"]);
});

test("a chosen category decides where a bought item goes", () => {
  const { findInventoryTarget } = load("lib/inventory/boughtItem");
  const item = { name: "Cherry", unit: "g", recipe_id: null };
  const inventory = [{ id: "a", name: "Cherry", unit: "g", category: "fruit" }, { id: "b", name: "Cherry", unit: "g", category: "flavorings" }];
  assert.equal(findInventoryTarget(item, 5, inventory, []), null);
  assert.deepEqual(findInventoryTarget({ ...item, category: "fruit" }, 5, inventory, []), { itemId: "a", amount: 5 });
  assert.equal(findInventoryTarget({ ...item, category: "yeast" }, 5, inventory, []).newItem.category, "yeast");
  assert.equal(findInventoryTarget({ ...item, category: "hops" }, 5, inventory, []), null);
  assert.equal(findInventoryTarget({ ...item, category: "packaging", subcategory: "Bottles" }, 5, inventory, []), null);
});

test("another harvest or color is a new inventory item", () => {
  const { findInventoryTarget } = load("lib/inventory/boughtItem");
  const { canCombineShoppingItems, combineDetails } = load("lib/inventory/shoppingList");
  const citra = { name: "Citra", unit: "g", recipe_id: null, amount: 50, category: "hops", hop_year: 2025 };
  const inventory = [{ id: "old", name: "Citra", unit: "g", category: "hops", hop_year: 2024, alpha_acid: "12" }];
  assert.equal(findInventoryTarget(citra, 50, inventory, []), null);
  assert.deepEqual(findInventoryTarget({ ...citra, hop_year: null, alpha_acid: 12 }, 50, inventory, []), { itemId: "old", amount: 50 });
  const { newItem } = findInventoryTarget({ ...citra, alpha_acid: 13.5 }, 50, inventory, []);
  assert.deepEqual([newItem.alpha_acid, newItem.hop_year], ["13.5", "2025"]);
  assert.equal(findInventoryTarget({ name: "Black", unit: "kg", recipe_id: null, category: "malts", ebc: 0 }, 1, [], []).newItem.ebc, "0");
  assert.equal(canCombineShoppingItems(citra, { ...citra, hop_year: 2024 }), false);
  assert.equal(canCombineShoppingItems(citra, { ...citra, hop_year: null }), true);
  assert.equal(combineDetails([{ ...citra, hop_year: null }, citra]).hop_year, 2025);
});

test("kegs are equipment, also when they were saved under bottling", () => {
  const { getInventoryItemCategory, isInventorySubcategory } = load("lib/inventory/categories");
  assert.deepEqual(getInventoryItemCategory("packaging", "Kegs"), { category: "equipment", subcategory: "Kegs" });
  assert.deepEqual(getInventoryItemCategory("packaging", "Caps"), { category: "packaging", subcategory: "Caps" });
  assert.equal(isInventorySubcategory("equipment", "Kegs"), true);
  assert.equal(isInventorySubcategory("packaging", "Kegs"), false);
});

test("the list as text only has headings when there are several types", () => {
  const malts = { label: "Malts", items: [{ name: "Maris Otter", amount: "2 kg" }] };
  const other = { label: "Other", items: [{ name: "Irish moss" }] };
  assert.equal(shoppingListText("Shopping list", [malts]), "Shopping list\n\n- Maris Otter: 2 kg");
  assert.equal(shoppingListText("Shopping list", [malts, other]), "Shopping list\n\nMalts\n- Maris Otter: 2 kg\n\nOther\n- Irish moss");
});
