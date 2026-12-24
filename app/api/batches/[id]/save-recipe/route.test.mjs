import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const compile = (path) => ts.transpileModule(readFileSync(path, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const helperExports = {};
runInNewContext(compile(new URL("../../../../../lib/recipes/fromBatch.ts", import.meta.url)), {
  exports: helperExports,
});
const source = compile(new URL("./route.ts", import.meta.url));
const batchId = "11111111-1111-1111-1111-111111111111";

function setup({ batch, existing = null, limit = { count: 0, isPremium: false }, linkError = null, insertError = null, labelError = null, user = { id: "brewer" } } = {}) {
  const labelCopies = [];
  const calls = [];
  const results = {
    batches: [{ data: batch, error: null }, { data: { id: batchId }, error: linkError }],
    recipes: [{ data: existing, error: null }, { data: insertError ? null : { id: "new-recipe" }, error: insertError }],
    batch_notes: [{ data: [{ note: "note" }], error: null }],
  };
  const supabase = {
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from(table) {
      const query = {};
      for (const method of ["select", "eq", "is", "order", "limit", "insert", "update"]) {
        query[method] = (...args) => {
          calls.push({ table, method, args });
          return query;
        };
      }
      const result = () => {
        const next = results[table].shift();
        assert.ok(next, `Unexpected query on ${table}`);
        return Promise.resolve(next);
      };
      query.maybeSingle = result;
      query.single = result;
      query.then = (resolve, reject) => result().then(resolve, reject);
      return query;
    },
  };
  const exports = {};
  runInNewContext(source, {
    exports,
    require(name) {
      if (name === "next/server") return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      if (name === "@/lib/supabase/supabaseServerFinal") return { supabaseServer: () => ({ supabase, serviceRole: {} }) };
      if (name === "@/lib/recipes/fromBatch") return helperExports;
      if (name === "@/lib/recipes/limits") return {
        FREE_RECIPE_LIMIT: 20,
        getRecipeLimitStatus: async () => limit,
        recipeLimitError: (count) => count >= 20 ? "limit" : null,
      };
      if (name === "@/lib/labels/labelDesigns") return {
        copyBatchLabelDesignToRecipe: async (_client, ...ids) => {
          labelCopies.push(ids);
          if (labelError) throw labelError;
        },
      };
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
  });
  return { ...exports, calls, labelCopies };
}

const finishedBatch = {
  id: batchId, user_id: "brewer", status: "finished", type: "Beer",
  name: "Batch", volume_l: 20, fg: 1.01, abv: 5, dry_hops: [{ name: "hop" }],
  boil_volume_l: 24, yeast_package_count: 2, beer_subtype: "all_grain",
  beer_style: "IPA", kit_url: null, secondary_startdate: "2026-01-01",
};
const request = () => [{}, { params: { id: batchId } }];

test("saves finished batch fields and notes, and links an unlinked batch", async () => {
  const api = setup({ batch: finishedBatch });
  const response = await api.POST(...request());
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { recipeId: "new-recipe", linked: true });
  const insert = api.calls.find((call) => call.method === "insert").args[0];
  assert.equal(insert.batch_id, batchId);
  assert.equal(insert.volume, 20);
  assert.equal(insert.boil_volume, 24);
  assert.equal(insert.dry_hops[0].name, "hop");
  assert.equal(insert.yeast_package_count, 2);
  assert.equal(insert.ingredients.beer_style, "IPA");
  assert.equal(insert.had_secondary, true);
  assert.equal(insert.notes_log[0].note, "note");
  assert.equal(insert.is_public, false);
  assert.ok(api.calls.some((call) => call.table === "batches" && call.method === "eq" && call.args[0] === "user_id" && call.args[1] === "brewer"));
  assert.ok(api.calls.some((call) => call.method === "is" && call.args[0] === "recipe_id"));
});

test("preserves source recipe and historical snapshot", async () => {
  for (const source of [{ recipe_id: "source" }, { recipe_snapshot: { name: "source" } }]) {
    const api = setup({ batch: { ...finishedBatch, ...source } });
    const response = await api.POST(...request());
    assert.equal(response.status, 201);
    assert.equal((await response.json()).linked, false);
    assert.equal(api.calls.some((call) => call.table === "batches" && call.method === "update"), false);
  }
});

test("saves legacy finished cider batches without replacing their ingredients", async () => {
  const api = setup({ batch: {
    ...finishedBatch, status: "Ferdig", type: "Cider", juice_type: "Apple",
    sugar_amount: 3, ingredients: [{ name: "berries" }],
  } });
  assert.equal((await api.POST(...request())).status, 201);
  const insert = api.calls.find((call) => call.method === "insert").args[0];
  assert.equal(insert.juice_type, "Apple");
  assert.equal(insert.sugar_amount, 3);
  assert.equal(insert.ingredients[0].name, "berries");
});

test("returns an existing saved recipe without creating another or checking the limit", async () => {
  const api = setup({ batch: finishedBatch, existing: { id: "existing" }, limit: { count: 20, isPremium: false } });
  const response = await api.POST(...request());
  assert.deepEqual(await response.json(), { recipeId: "existing", alreadySaved: true });
  assert.equal(api.calls.some((call) => call.method === "insert"), false);
});

test("rejects unauthenticated, inaccessible and unfinished batches", async () => {
  for (const [options, status] of [
    [{ user: null }, 401],
    [{ batch: null }, 404],
    [{ batch: { ...finishedBatch, status: "active" } }, 409],
  ]) {
    const api = setup(options);
    assert.equal((await api.POST(...request())).status, status);
    assert.equal(api.calls.some((call) => call.method === "insert"), false);
  }
});

test("enforces recipe limit and reports a saved recipe if linking fails", async () => {
  const limited = setup({ batch: finishedBatch, limit: { count: 20, isPremium: false } });
  assert.equal((await limited.POST(...request())).status, 403);
  assert.equal(limited.calls.some((call) => call.method === "insert"), false);

  const raceLimit = setup({
    batch: finishedBatch,
    insertError: { code: "23514", message: "Free accounts can save up to 20 recipes." },
  });
  const limitResponse = await raceLimit.POST(...request());
  assert.equal(limitResponse.status, 403);
  assert.equal((await limitResponse.json()).error, "recipe_limit");

  const failedLink = setup({ batch: finishedBatch, linkError: { message: "denied" } });
  const response = await failedLink.POST(...request());
  assert.equal(response.status, 500);
  assert.equal((await response.json()).recipeId, "new-recipe");
});

test("copies the label design, and still saves the recipe when that fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const saved = setup({ batch: finishedBatch });
  assert.equal((await (await saved.POST(...request())).json()).warning, undefined);
  assert.deepEqual(saved.labelCopies, [[batchId, "new-recipe", "brewer"]]);

  const failed = setup({ batch: finishedBatch, labelError: new Error("storage") });
  const response = await failed.POST(...request());
  assert.ok(response.ok);
  const body = await response.json();
  assert.equal(body.recipeId, "new-recipe");
  assert.match(body.warning, /label design could not be transferred/);
});
