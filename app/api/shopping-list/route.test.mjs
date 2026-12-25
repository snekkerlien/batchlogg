import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const compile = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const source = compile("./route.ts");
const listSource = compile("../../../lib/inventory/shoppingList.ts");
const id = (number) => `11111111-1111-4111-8111-${String(number).padStart(12, "0")}`;
const [USER, RECIPE, OTHER_RECIPE, FOREIGN, STOCK, ITEM] = [0, 1, 2, 3, 4, 5].map(id);
const plain = (value) => JSON.parse(JSON.stringify(value));

async function call(method, body, { listed = [], url = "http://localhost/api/shopping-list" } = {}) {
  const writes = [];
  const tables = {
    recipes: [{ id: RECIPE }, { id: OTHER_RECIPE }],
    inventory_items: [{ id: STOCK, unit: "g" }],
    shopping_list_items: listed,
  };
  const serviceRole = {
    from(table) {
      let rows = tables[table];
      let single = false;
      assert.ok(rows, table);
      const query = {
        select: () => query,
        eq(column, value) {
          if (column === "id") rows = rows.filter((row) => row.id === value);
          if (column === "user_id") assert.equal(value, USER);
          return query;
        },
        in(column, values) { rows = rows.filter((row) => values.includes(row[column])); return query; },
        order: () => query,
        single() { single = true; return query; },
        maybeSingle() { single = true; return query; },
        insert(row) { writes.push(["insert", plain(row)]); rows = [{ id: ITEM, ...row }]; return query; },
        update(row) { writes.push(["update", plain(row)]); rows = tables[table].map((entry) => ({ ...entry, ...row })); return query; },
        delete() { writes.push(["delete"]); return query; },
        then: (resolve, reject) => Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve, reject),
      };
      return query;
    },
  };
  const list = { exports: {} };
  runInNewContext(listSource, { module: list, exports: list.exports, require: () => ({ convertIngredientAmount: () => null }) });
  const modules = {
    "next/server": { NextResponse: { json: (data, options) => Response.json(data, options) } },
    "@/lib/auth/plan": { premiumGateResponse: async () => null },
    "@/lib/inventory/categories": {
      SNUS_CATEGORIES: [],
      INVENTORY_CATEGORIES: [{ id: "malts" }, { id: "hops" }],
      isInventorySubcategory: (category, subcategory) => category === "malts" && subcategory === "Base Malt",
    },
    "@/lib/inventory/newInventoryItem": {},
    "@/lib/inventory/shoppingList": list.exports,
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({ serviceRole, supabase: { auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) } } }),
    },
  };
  const route = { exports: {} };
  runInNewContext(source, { module: route, exports: route.exports, require: (name) => modules[name], console: { error() {} } });
  const response = await route.exports[method]({ json: async () => body, nextUrl: new URL(url) });
  return { status: response.status, body: await response.json(), writes };
}

const citra = { name: "Citra", amount: 50, unit: "g" };

test("a combined item remembers every recipe it is for", async () => {
  const listed = [{ ...citra, id: ITEM, recipe_id: RECIPE, recipe_ids: [RECIPE], is_checked: false }];
  const { status, writes } = await call("POST", { ...citra, recipe_id: OTHER_RECIPE }, { listed });
  assert.equal(status, 201);
  assert.equal(writes[0][1].amount, 100);
  assert.deepEqual(writes[0][1].recipe_ids, [RECIPE, OTHER_RECIPE]);
});

test("an item can tell what it is for without being covered by stock", async () => {
  const { writes } = await call("POST", { ...citra, recipe_id: null, recipe_ids: [RECIPE] });
  assert.equal(writes[0][1].recipe_id, null);
  assert.deepEqual(writes[0][1].recipe_ids, [RECIPE]);
  assert.equal((await call("POST", { ...citra, recipe_id: null, recipe_ids: [FOREIGN] })).status, 404);
  assert.equal((await call("POST", { ...citra, recipe_ids: ["x"] })).status, 400);
});

test("a chosen category is saved, and an unknown one is refused", async () => {
  const malt = { name: "Bohemian", amount: 2, unit: "kg", category: "malts", subcategory: "Base Malt" };
  const { writes } = await call("POST", malt);
  assert.deepEqual([writes[0][1].category, writes[0][1].subcategory], ["malts", "Base Malt"]);
  assert.equal((await call("POST", { ...malt, category: "snus" })).status, 400);
  assert.equal((await call("POST", { ...malt, category: "hops" })).status, 400);
  assert.equal((await call("POST", { ...malt, category: null })).status, 400);
});

test("alpha acid, harvest year and color are checked and only kept where they belong", async () => {
  const hop = { ...citra, category: "hops", alpha_acid: 12.5, hop_year: 2025, ebc: 5 };
  const [[, row]] = (await call("POST", hop)).writes;
  assert.deepEqual([row.alpha_acid, row.hop_year, row.ebc], [12.5, 2025, null]);
  const [[, malt]] = (await call("POST", { ...hop, category: "malts", ebc: 0 })).writes;
  assert.deepEqual([malt.alpha_acid, malt.hop_year, malt.ebc], [null, null, 0]);
  for (const wrong of [{ alpha_acid: 0 }, { alpha_acid: 101 }, { hop_year: 25 }, { hop_year: 2025.5 }, { hop_year: [2025] }]) {
    assert.equal((await call("POST", { ...hop, ...wrong })).status, 400);
  }
  assert.equal((await call("POST", { ...hop, category: "malts", ebc: -1 })).status, 400);
});

test("a removed item is returned, so that it can be brought back", async () => {
  const listed = [{ ...citra, id: ITEM, inventory_created: true }];
  const { body } = await call("DELETE", null, { listed, url: `http://localhost/api/shopping-list?id=${ITEM}` });
  assert.deepEqual(body.item, listed[0]);
});

test("bringing an item back keeps its place and its link to the inventory", async () => {
  const item = {
    ...citra, id: ITEM, recipe_id: RECIPE, recipe_ids: [RECIPE, FOREIGN], is_checked: true, created_at: "2026-01-02T00:00:00.000Z",
    category: "hops", subcategory: null, alpha_acid: 12.5, hop_year: 2025, ebc: null, inventory_item_id: STOCK, inventory_amount: 100, inventory_unit: "kg", inventory_created: true,
  };
  const { status, writes } = await call("PUT", { item });
  assert.equal(status, 201);
  assert.deepEqual(writes, [["insert", { ...item, user_id: USER, recipe_ids: [RECIPE], inventory_unit: "g" }]]);
});

test("bringing an item back never links to someone else's recipe or inventory", async () => {
  const item = { ...citra, id: ITEM, recipe_id: FOREIGN, is_checked: true, inventory_item_id: FOREIGN, inventory_amount: 100 };
  const [[, row]] = (await call("PUT", { item })).writes;
  assert.equal(row.recipe_id, null);
  assert.deepEqual(row.recipe_ids, []);
  assert.equal("inventory_item_id" in row, false);
  assert.equal((await call("PUT", { item: { ...item, id: "x" } })).status, 400);
  assert.equal((await call("PUT", {})).status, 400);
});
