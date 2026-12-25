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

const { getSavedRecipeShoppingRequirements, recipeRequirementsFromSavedRecipe } = load("lib/inventory/recipeInventory");
const { canCombineShoppingItems, subtractInventory } = load("lib/inventory/shoppingList");
const stock = (name, amount, unit = "g", category = "hops", id = `${name}-${category}-${amount}`) =>
  ({ id, name, amount, unit, category, subcategory: null, minimum_amount: 0 });
const need = (id, name, amount, unit = "g", recipe_id = "recipe") => ({ id, name, amount, unit, recipe_id });

test("every hop is added in full, even when it is in stock", () => {
  const recipe = {
    type: "Beer",
    hops: [{ name: "Magnum", amount: "3" }, { name: "Mosaic", amount: "4.1" }],
    dry_hops: [{ name: "mosaic ", amount: "4.3" }, { name: "Galaxy", amount: "" }],
  };
  assert.deepEqual(getSavedRecipeShoppingRequirements(recipe, [stock("Magnum", 100)]), [
    { name: "Magnum", amount: 3, unit: "g" },
    { name: "Mosaic", amount: 8.4, unit: "g" },
    { name: "Galaxy", amount: null, unit: "g" },
  ]);
  // Taking ingredients out of inventory still only uses measured rows.
  assert.equal(recipeRequirementsFromSavedRecipe(recipe).some((item) => item.name === "Galaxy"), false);
});

test("additives without an amount are added and long notes cannot break the request", () => {
  const note = "at the very end of the boil, then stir gently";
  const result = getSavedRecipeShoppingRequirements({ type: "Beer", additives: `Whirlfloc\nIrish moss: 5 g\nPeel: 10 g ${note}\nWater: 3 l` }, []);
  assert.deepEqual(result, [
    { name: "Whirlfloc", amount: null, unit: "" },
    { name: "Irish moss", amount: 5, unit: "g" },
    { name: `Peel: 10 g ${note}`, amount: null, unit: "" },
  ]);
});

test("honey keeps the unit of the inventory item it was picked from", () => {
  const honey = { ...stock("Wildflower", 5, "kg", "fermentables"), subcategory: "Honey" };
  assert.deepEqual(getSavedRecipeShoppingRequirements({ type: "Mead", honey_type: "Wildflower", honey_amount: 1.5 }, [honey]), [
    { name: "Wildflower", amount: 1.5, unit: "kg" },
  ]);
});

test("stock is only used once across the list", () => {
  const result = subtractInventory(
    [need("a", "Harlequin", 75), need("b", "harlequin", 0.17, "kg"), need("c", "Citra", 20)],
    [stock("Harlequin", 100)]
  );
  assert.deepEqual(result.get("a"), { inStock: 75, toBuy: 0 });
  assert.deepEqual(result.get("b"), { inStock: 0.025, toBuy: 0.145 });
  assert.deepEqual(result.get("c"), { inStock: 0, toBuy: 20 });
});

test("several harvests add up, but manual items and unclear matches are left alone", () => {
  assert.deepEqual(
    subtractInventory([need("a", "Galaxy", 60)], [stock("Galaxy", 50), stock("Galaxy", 5)]).get("a"),
    { inStock: 55, toBuy: 5 }
  );
  assert.equal(subtractInventory([need("a", "Galaxy", 60, "g", null)], [stock("Galaxy", 50)]).get("a").toBuy, 60);
  assert.equal(subtractInventory([need("a", "Cherry", 60)], [stock("Cherry", 50, "g", "fruit"), stock("Cherry", 50, "g", "flavorings")]).get("a").toBuy, 60);
  assert.equal(subtractInventory([need("a", "Galaxy", 1, "pcs")], [stock("Galaxy", 50)]).get("a").toBuy, 1);
});

test("recipe needs are combined with each other, not with manual items", () => {
  assert.equal(canCombineShoppingItems(need("a", "Citra", 5), need("b", " citra", 5, "G", "other")), true);
  assert.equal(canCombineShoppingItems(need("a", "Citra", 5), need("b", "Citra", 5, "g", null)), false);
  assert.equal(canCombineShoppingItems(need("a", "Citra", 0), need("b", "Citra", 5)), false);
});

test("a combined need can use the stock that is reserved for each of its recipes", () => {
  const reserved = { ...stock("Citra", 0), reservedFor: { ale: 30, porter: 20 } };
  const item = { ...need("a", "Citra", 60, "g", "ale"), recipe_ids: ["ale", "porter"] };
  assert.deepEqual(subtractInventory([item], [reserved]).get("a"), { inStock: 50, toBuy: 10 });
});
