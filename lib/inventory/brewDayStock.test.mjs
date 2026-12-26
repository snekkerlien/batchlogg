import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  const code = ts.transpileModule(readFileSync(new URL(`${path}.ts`, root), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", code)(exports, (name) => load(name.replace("@/", "")));
  return exports;
}

const { findTakenStock } = load("lib/inventory/brewDayStock");
const { brewDayStockNeeds, takeBrewDayStock } = load("lib/brewDayStock");
const { loadPlannedBrews, withReservations } = load("lib/inventory/loadReservations");
const { availableStock } = load("lib/inventory/dryHopStock");

const ale = {
  name: "Ale", type: "Beer", volume: 20, yeast: "US-05", yeast_package_count: 1,
  malts: [{ name: "Pale", amount: "4", unit: "kg" }],
  hops: [{ name: "Citra", amount: "20", time: "60" }],
  dry_hops: [{ name: "Citra", amount: "50", contact: "5" }],
  additives: "Irish moss: 5 g\nWater: 10 l",
};
const item = (id, name, amount, unit, category) => ({ id, name, amount, unit, category, subcategory: null });
const hourAgo = () => new Date(Date.now() - 3_600_000).toISOString();
const taken = (event_id, extra = {}) =>
  ({ event_id, plan_id: null, recipe_id: "ale", starts_at: hourAgo(), usage: [], ...extra });
const event = (extra = {}) => ({
  id: "day", host_id: "me", recipe_id: "ale", recipe_snapshot: ale,
  starts_at: hourAgo(), ends_at: null, batch_id: null, ...extra,
});

/** Answers each table with its rows, whatever the filters are, and records the functions that are called. */
function database(tables) {
  const calls = [];
  return {
    calls,
    rpc: async (name, values) => {
      calls.push([name, values]);
      return { error: null };
    },
    from: (table) => {
      const answer = tables[table] ?? [];
      const many = answer.code ? { data: null, error: answer } : { data: answer, error: null };
      const query = new Proxy({}, {
        get: (_, key) => {
          if (key === "then") return (done, failed) => Promise.resolve(many).then(done, failed);
          if (key === "maybeSingle") return async () => ({ data: many.data?.[0] ?? null, error: many.error });
          return () => query;
        },
      });
      return query;
    },
  };
}

test("a Brew Day needs everything but water and the dry hops of a beer", () => {
  const { usage, missing, unclear } = brewDayStockNeeds(event(), ale, [
    item("pale", "Pale", 3000, "g", "malts"), item("citra", "Citra", 100, "g", "hops"),
    item("us1", "US-05", 2, "pcs", "yeast"), item("us2", "US-05", 2, "pcs", "yeast"),
  ]);
  assert.deepEqual(usage, [
    { inventory_item_id: "pale", name: "Pale", amount: 3000, unit: "g" },
    { inventory_item_id: "citra", name: "Citra", amount: 20, unit: "g" },
  ]);
  assert.deepEqual(missing, [
    { name: "Pale", amount: 1000, unit: "g" },
    { name: "Irish moss", amount: 5, unit: "g" },
  ]);
  assert.deepEqual(unclear, ["US-05"]);
});

test("the batch is matched to the Brew Day that took its ingredients", () => {
  const rows = [taken("a", { plan_id: "plan" }), taken("b"), taken("old", { recipe_id: "ipa", starts_at: "2026-01-01T10:00:00Z" })];
  assert.equal(findTakenStock(rows, { brewDayId: "b", planId: "plan" })?.event_id, "b");
  assert.equal(findTakenStock(rows, { brewDayId: "other", planId: "plan", recipeId: "ale" }), null);
  assert.equal(findTakenStock(rows, { planId: "plan" })?.event_id, "a");
  assert.equal(findTakenStock(rows, { recipeId: "ale" })?.event_id, "a");
  // Another planned brew of the same recipe is not the one that was brewed with the crew.
  assert.equal(findTakenStock(rows, { planId: "next", recipeId: "ale" })?.event_id, "b");
  assert.equal(findTakenStock(rows.slice(0, 1), { planId: "next", recipeId: "ale" }), null);
  assert.equal(findTakenStock(rows, { recipeId: "ipa" }), null);
  assert.equal(findTakenStock(rows, {}), null);
});

test("what the Brew Day took is available to its own batch and nobody else", async () => {
  const client = database({
    profiles: [{ use_inventory_for_batches: true }],
    planned_brews: [{
      id: "plan", recipe_id: "ale", planned_date: "2026-12-26", volume_l: 20, kar_id: null,
      created_at: "2026-12-25", recipe: { ...ale, id: "ale" },
    }],
    brew_day_stock: [taken("day", {
      plan_id: "plan", usage: [{ inventory_item_id: "pale", name: "Pale", amount: 4, unit: "kg" }],
    })],
  });
  const items = [item("pale", "Pale", 1, "kg", "malts"), item("citra", "Citra", 80, "g", "hops")];
  const available = async (starting) => (await withReservations(client, "me", items, starting)).map(availableStock);
  // The plan only keeps its dry hops.
  assert.equal((await loadPlannedBrews(client, "me"))[0].stock_taken, true);
  assert.deepEqual(await available(), [1, 30]);
  assert.deepEqual(await available({ brewDayId: "day" }), [5, 80]);
  assert.deepEqual(await available({ planId: "plan" }), [5, 80]);
  assert.deepEqual(await available({ recipeId: "ale" }), [5, 80]);
  assert.deepEqual(await available({ planId: "plan", keepTaken: true }), [1, 80]);
});

test("only a Brew Day in progress without a batch takes ingredients, when the host uses inventory", async () => {
  const items = [item("pale", "Pale", 10, "kg", "malts")];
  const run = async (tables, changes) => {
    const client = database({ inventory_items: items, profiles: [{ use_inventory_for_batches: true }], ...tables });
    await takeBrewDayStock(client, event(changes), async () => ({ id: "plan" }));
    return client.calls;
  };
  const [[name, values], ...more] = await run();
  assert.equal(name, "take_brew_day_stock");
  assert.equal(values.p_plan_id, "plan");
  assert.deepEqual(values.p_usage, [{ inventory_item_id: "pale", name: "Pale", amount: 4, unit: "kg" }]);
  assert.equal(more.length, 0);

  assert.deepEqual(await run({}, { batch_id: "batch" }), []);
  assert.deepEqual(await run({}, { starts_at: "2999-01-01T10:00:00Z" }), []);
  assert.deepEqual(await run({}, { ends_at: hourAgo() }), []);
  assert.deepEqual(await run({ brew_day_stock: [{ event_id: "day" }] }), []);
  assert.deepEqual(await run({ profiles: [{ use_inventory_for_batches: false }] }), []);
  // Before the migration is applied.
  assert.deepEqual(await run({ brew_day_stock: { code: "PGRST205" } }), []);
});
