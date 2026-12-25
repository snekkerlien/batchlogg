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

const { ingredientGroups, secondaryGroup } = load("lib/brewing/printSheet");
const t = (key) => key;
const rows = (recipe, system = "metric") => Object.fromEntries(
  ingredientGroups(recipe, system, t).map((group) => [group.title, group.rows.map((row) => [row.name, row.detail, row.amount])])
);

test("a beer is printed with its share of malts, hop times and additives", () => {
  const beer = {
    type: "Beer",
    ingredients: { beer_subtype: "all_grain" },
    malts: [{ name: "Maris Otter", amount: "4.5", ebc: "5" }, { name: "Black", amount: "0.5" }],
    hops: [
      { name: "Magnum", amount: "10", time: "60", alpha: "12" },
      { name: "Citra", amount: "30", time: "15", addition_type: "whirlpool", temperature: "80", year: 2025 },
    ],
    dry_hops: [{ name: "Mosaic", amount: "50", contact: "4" }],
    yeast: "US-05", yeast_package_count: 2, additives: "Irish moss at 15 min.: 4 g",
  };
  assert.deepEqual(rows(beer), {
    Malts: [["Maris Otter", "EBC 5 · 90%", "4.5 kg"], ["Black", "10%", "0.5 kg"]],
    Hops: [["Magnum", "60 min · 12% alpha", "10 g"], ["Citra", "Whirlpool · 15 min · 80 °C · 2025", "30 g"]],
    "Dry hops": [["Mosaic", "4 days contact", "50 g"]],
    Yeast: [["US-05", "", "× 2"]],
    Additives: [["Irish moss", "15 min", "4 g"]],
  });
  assert.equal(rows(beer, "imperial").Malts[0][2], "9.92 lb");
  assert.match(rows(beer, "imperial").Hops[1][1], /176 °F/);
});

test("every batch type prints its own ingredients, and empty ones are left out", () => {
  assert.deepEqual(rows({ type: "Mead", honey_type: "Heather", honey_amount: 3, base_liquid_amount: 10, fruits: [{ name: "Cherry", amount: 1, unit: "kg" }], malts: [] }), {
    "Base liquid": [["Water", "", "10 L"]], Honey: [["Heather", "", "3 kg"]], Fruits: [["Cherry", "", "1 kg"]],
  });
  assert.deepEqual(rows({ type: "Cider", juice_type: "Apple", sugar_amount: 0 }), { Juice: [["Apple", "", ""]] });
  assert.deepEqual(rows({ type: "Wine", juice_type: "Merlot", sugar_amount: 1 }), { "Must / juice": [["Merlot", "", ""]], "Sugar added": [["Sugar", "", "1 kg"]] });
  assert.deepEqual(rows({ type: "Other", ingredients: { items: [{ name: "Tea", amount: 10, unit: "g" }] } }), { Ingredients: [["Tea", "", "10 g"]] });
  assert.deepEqual(rows({ type: "Beer" }), {});
});

test("secondary additions keep old free text", () => {
  assert.equal(secondaryGroup({ type: "Mead", secondary_additions: "Vanilla" }, "metric").text, "Vanilla");
  const saved = JSON.stringify({ version: 1, additives: [], fruits: [{ name: "Raspberry", amount: "500", unit: "g" }] });
  assert.deepEqual(secondaryGroup({ type: "Mead", secondary_additions: saved }, "metric"), { rows: [{ name: "Raspberry", detail: "", amount: "500 g" }], text: "" });
});
