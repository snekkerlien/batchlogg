import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as temperatures from "../../../../../lib/brewing/temperatures.ts";

const ts = createRequire(import.meta.url)("typescript");
const load = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const historySource = load("./route.ts");
const readingSource = load("../../../sg/route.ts");
const BATCH = "11111111-1111-4111-8111-111111111111";
const ROW = "22222222-2222-4222-8222-222222222222";

function setup(source, { user = { id: "user-1" }, access = {}, rows = [], fail = false } = {}) {
  const calls = [];
  const activity = [];
  const serviceRole = {
    from(table) {
      const call = { table, filters: {} };
      calls.push(call);
      const query = {
        select() { return query; },
        order() { return query; },
        eq(field, value) { call.filters[field] = value; return query; },
        range(from, to) { call.range = [from, to]; return query; },
        insert(values) { call.insert = JSON.parse(JSON.stringify(values)); return query; },
        delete() { call.deleted = true; return query; },
        maybeSingle() { return query; },
        then(resolve, reject) {
          const data = table === "batches" ? { id: BATCH } : call.range ? rows.slice(call.range[0], call.range[1] + 1) : null;
          return Promise.resolve(fail && table !== "batches" ? { data: null, error: { message: "down" } } : { data, error: null })
            .then(resolve, reject);
        },
      };
      return query;
    },
  };
  const modules = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    supabase: { supabaseServer: () => ({ serviceRole, supabase: { auth: { getUser: async () => ({ data: { user }, error: null }) } } }) },
    "@/lib/auth/plan": { hasPremiumAccess: async () => false },
    "@/lib/brewing/sgBatchAccess": { getAccessibleBatches: async () => access },
    "@/lib/brewing/batchActivity": { recordBatchActivity: async (...args) => { activity.push(args); return true; } },
    "@/lib/brewing/temperatures": temperatures,
  };
  const exports = {};
  runInNewContext(source, {
    exports, URL, console: { error() {} },
    require: (name) => modules[name.endsWith("supabaseServerFinal") ? "supabase" : name],
  });
  const send = (method, body) => exports[method](
    new Request("https://example.com", { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { params: { id: BATCH } },
  );
  return { send, calls, activity };
}

test("lists the whole history oldest first and marks manual temperatures", async () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({
    id: `r${i}`, device_name: i === 0 ? "@manual" : "Fridge", temperature_c: "18.50", created_at: `t${i}`,
  }));
  const response = await setup(historySource, { rows }).send("GET");
  const { temperatures: list } = await response.json();
  assert.equal(list.length, 1001);
  assert.equal(list[0].at, "t1000");
  assert.deepEqual(list.at(-1), { id: "r0", device: null, temperatureC: 18.5, at: "t0" });
});

test("deletes one temperature or a whole device, only on this batch", async () => {
  const route = setup(historySource);
  assert.equal((await route.send("DELETE", { id: ROW })).status, 200);
  assert.equal((await route.send("DELETE", { device: "Fridge" })).status, 200);
  assert.deepEqual(route.calls.map((call) => call.filters), [
    { batch_id: BATCH, id: ROW },
    { batch_id: BATCH, device_name: "Fridge" },
  ]);
  for (const body of [{}, { id: "bad" }, { id: "bad", device: "Fridge" }, { device: "" }]) {
    assert.equal((await route.send("DELETE", body)).status, 400);
  }
  assert.equal(route.calls.length, 2);
});

test("history needs sign-in and access to the batch", async () => {
  for (const [options, status] of [[{ user: null }, 401], [{ access: { error: "gone", status: 404 } }, 404]]) {
    const route = setup(historySource, options);
    assert.equal((await route.send("GET")).status, status);
    assert.equal((await route.send("DELETE", { id: ROW })).status, status);
    assert.equal(route.calls.length, 0);
  }
});

test("a reading can hold gravity, temperature, or both", async () => {
  const saved = async (body) => {
    const route = setup(readingSource);
    assert.equal((await route.send("POST", { batchId: BATCH, ...body })).status, 200);
    const { table, insert } = route.calls.find((call) => call.insert);
    return { table, insert, activity: route.activity.length };
  };
  assert.deepEqual(await saved({ sg: 1.05 }), { table: "sg_readings", insert: { batch_id: BATCH, sg: 1.05 }, activity: 1 });
  assert.deepEqual(await saved({ sg: 1.05, temperatureC: 0 }), {
    table: "sg_readings", insert: { batch_id: BATCH, sg: 1.05, temperature_c: 0 }, activity: 1,
  });
  assert.deepEqual(await saved({ sg: null, temperatureC: 19.5 }), {
    table: "batch_temperatures", insert: { batch_id: BATCH, device_name: "@manual", temperature_c: 19.5 }, activity: 0,
  });
});

test("empty and impossible readings are refused, and a failed save is reported", async () => {
  for (const body of [{}, { sg: 0 }, { sg: "1.05" }, { temperatureC: 200 }, { sg: 1.05, temperatureC: "20" }]) {
    const route = setup(readingSource);
    assert.equal((await route.send("POST", { batchId: BATCH, ...body })).status, 400, JSON.stringify(body));
    assert.equal(route.calls.length, 0);
  }
  assert.equal((await setup(readingSource, { fail: true }).send("POST", { batchId: BATCH, temperatureC: 20 })).status, 500);
});
