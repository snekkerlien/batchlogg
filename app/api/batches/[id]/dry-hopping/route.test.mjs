import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as dryHopSchedule from "../../../../../lib/brewing/dryHopSchedule.ts";

const ts = createRequire(import.meta.url)("typescript");
const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const ID = "11111111-1111-4111-8111-111111111111";
const BEER = {
  type: "Beer",
  status: "Sekundær",
  startdato: "2026-12-10",
  dry_hops: [{ name: "Citra", amount: "50", contact: "7" }],
};

function setup({ batch = {}, user = { id: "user-1" }, access = {}, updateError = null } = {}) {
  const writes = [];
  const calls = [];
  const serviceRole = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return { data: { dry_hops_added: {}, dry_hop_stock: {} }, error: null };
    },
    from() {
      let write = null;
      const query = {
        select() { return query; },
        eq() { return query; },
        maybeSingle() { return query; },
        update(values) { write = values; return query; },
        then(resolve, reject) {
          if (write && !updateError) writes.push(write);
          return Promise.resolve(
            write ? { error: updateError } : { data: { ...BEER, ...batch }, error: null }
          ).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const modules = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({
        serviceRole,
        supabase: { auth: { getUser: async () => ({ data: { user }, error: null }) } },
      }),
    },
    "@/lib/brewing/sgBatchAccess": { getAccessibleBatches: async () => access },
    "@/lib/brewing/dryHopSchedule": dryHopSchedule,
    "@/lib/inventory/convertIngredientAmount": { convertIngredientAmount: (amount) => amount / 1000 },
    "@/lib/inventory/dryHopStock": { parseDryHopStock: (value) => value ?? null },
    "@/lib/connect/batches": { ACTIVE_BATCH_STATUSES: ["Aktiv", "Sekundær"] },
  };
  const exports = {};
  runInNewContext(source, { exports, console: { error() {} }, require: (name) => modules[name] });
  const send = async (body) =>
    (await exports.PATCH(
      new Request("https://example.com", { method: "PATCH", body: JSON.stringify(body) }),
      { params: { id: ID } }
    )).status;
  return { send, writes, calls };
}

test("the start date can be set and cleared", async () => {
  const { send, writes } = setup();
  assert.equal(await send({ startDate: "2026-12-28" }), 200);
  assert.equal(await send({ startDate: null }), 200);
  assert.deepEqual(writes.map((write) => write.dry_hop_startdate), ["2026-12-28", null]);
});

test("invalid requests change nothing", async () => {
  const start = { startDate: "2026-12-28" };
  for (const [options, body, status] of [
    [{}, {}, 400],
    [{}, { startDate: "2026-02-30" }, 400],
    [{}, { startDate: "2026-12-09" }, 400],
    [{ user: null }, start, 401],
    [{ access: { error: "no", status: 404 } }, start, 404],
    [{ batch: { status: "Ferdig" } }, start, 409],
    [{ batch: { type: "Mead" } }, start, 409],
    [{ batch: { dry_hops: [] } }, start, 409],
    [{ updateError: { code: "PGRST204" } }, start, 503],
  ]) {
    const { send, writes } = setup(options);
    assert.equal(await send(body), status, JSON.stringify([options, body]));
    assert.deepEqual(writes, []);
  }
});

test("reserved dry hops are taken from the stock when they are checked off", async () => {
  const [{ key }] = dryHopSchedule.parseDryHops("Beer", BEER.dry_hops);
  const { send, writes, calls } = setup({ batch: { dry_hop_stock: { [key]: { itemId: "item" } } } });
  assert.equal(await send({ hopKey: key, added: true }), 200);
  assert.deepEqual(writes, []);
  assert.equal(calls[0][0], "set_dry_hop_added");
  assert.deepEqual({ ...calls[0][1] }, { p_batch_id: ID, p_hop_key: key, p_added: true, p_amount: 0.05 });
});

test("additions are checked off and unchecked one at a time", async () => {
  const dry_hops = [...BEER.dry_hops, { name: "Mosaic", amount: "30", contact: "3" }];
  const [citra, mosaic] = dryHopSchedule.parseDryHops("Beer", dry_hops).map((hop) => hop.key);
  const time = "2026-12-28T10:00:00.000Z";
  const dry_hops_added = { [citra]: time, "removed hop|3|1": time };

  const check = setup({ batch: { dry_hops, dry_hops_added } });
  assert.equal(await check.send({ hopKey: mosaic, added: true }), 200);
  assert.deepEqual(Object.keys(check.writes[0].dry_hops_added), [citra, mosaic]);
  assert.equal(check.writes[0].dry_hops_added[citra], time);
  assert.equal("dry_hop_startdate" in check.writes[0], false);

  const uncheck = setup({ batch: { dry_hops, dry_hops_added } });
  assert.equal(await uncheck.send({ hopKey: citra, added: false }), 200);
  assert.deepEqual(Object.keys(uncheck.writes[0].dry_hops_added), []);

  for (const [batch, body, status] of [
    [{}, { hopKey: "unknown", added: true }, 409],
    [{}, { hopKey: citra }, 400],
    [{ status: "Ferdig" }, { hopKey: citra, added: true }, 409],
  ]) {
    const { send, writes } = setup({ batch });
    assert.equal(await send(body), status);
    assert.deepEqual(writes, []);
  }
});
