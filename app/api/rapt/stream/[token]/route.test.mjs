import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as raptStream from "../../../../../lib/connect/raptStream.ts";

const ts = createRequire(import.meta.url)("typescript");
const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const TOKEN = "a".repeat(43);
const CONTROLLER = { deviceId: "controller-1", data: { temperature: 18 } };
const PILL = { event: "telemetry", deviceId: "pill-1", data: { temperature: 20.5, gravity: 1.05 } };

function setup({ batchId = "batch-1", status = "Aktiv", known = [], denied = null, access = {}, failOn = null, savedGravity = null } = {}) {
  const writes = [];
  const serviceRole = {
    from(table) {
      const filters = {};
      let write = null;
      const query = {
        select() { return query; },
        limit() { return query; },
        eq(field, value) { filters[field] = value; return query; },
        update(values) { write = values; return query; },
        upsert(values) { write = values; return query; },
        maybeSingle() { return query; },
        single() { return query; },
        then(resolve, reject) {
          if (write) writes.push({ table, values: write });
          const data = {
            rapt_streams: filters.token === TOKEN ? { user_id: "user-1" } : null,
            rapt_devices: write
              ? { id: "row-1", name: write.name ?? null, batch_id: batchId, gravity: write.gravity ?? savedGravity }
              : known,
            batches: { status },
          }[table] ?? null;
          return Promise.resolve(table === failOn ? { data: null, error: { message: "down" } } : { data, error: null })
            .then(resolve, reject);
        },
      };
      return query;
    },
  };
  const modules = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/supabase/supabaseServerFinal": { supabaseServer: () => ({ serviceRole }) },
    "@/lib/brewing/sgBatchAccess": { getAccessibleBatches: async () => access },
    "@/lib/connect/auth": { checkConnectAccess: async () => denied },
    "@/lib/connect/batches": { ACTIVE_BATCH_STATUSES: ["Aktiv"] },
    "@/lib/connect/raptStream": raptStream,
  };
  const exports = {};
  runInNewContext(source, { exports, console: { error() {} }, require: (name) => modules[name] });
  const send = (body, token = TOKEN) => exports.POST(
    new Request("https://example.com", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }),
    { params: { token } },
  );
  return { send, writes, to: (table) => writes.filter((write) => write.table === table).map((write) => write.values) };
}

test("saves a Pill reading on its batch", async () => {
  const route = setup();
  const response = await route.send(PILL);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accepted: true });
  const [device] = route.to("rapt_devices");
  assert.equal(device.user_id, "user-1");
  assert.equal(device.external_id, "pill-1");
  const [reading] = route.to("sg_readings");
  assert.equal(reading.batch_id, "batch-1");
  assert.equal(reading.sg, 1.05);
  assert.equal(reading.temperature_c, 20.5);
  assert.equal(route.to("rapt_streams")[0].last_problem, null);
});

test("saves a controller's temperature on its batch, apart from gravity", async () => {
  const route = setup();
  assert.equal((await route.send(CONTROLLER)).status, 200);
  assert.equal(route.to("sg_readings").length, 0);
  const [temperature] = route.to("batch_temperatures");
  assert.equal(temperature.batch_id, "batch-1");
  assert.equal(temperature.temperature_c, 18);
  assert.equal(temperature.device_name, "RAPT ER-1");
  assert.equal(temperature.id, raptStream.raptTemperatureId("row-1", "batch-1", Date.parse(temperature.created_at)));

  for (const options of [{ batchId: null }, { status: "Ferdig" }, { access: { error: "gone", status: 404 } }, { savedGravity: 1.05 }]) {
    const skipped = setup(options);
    assert.equal((await skipped.send(CONTROLLER)).status, 200);
    assert.equal(skipped.to("batch_temperatures").length + skipped.to("sg_readings").length, 0);
  }
  assert.equal((await setup({ failOn: "batch_temperatures" }).send(CONTROLLER)).status, 503);
});

test("does not write gravity without an active, accessible batch or a gravity", async () => {
  for (const [options, body] of [
    [{ batchId: null }, PILL],
    [{ status: "Ferdig" }, PILL],
    [{ access: { error: "gone", status: 404 } }, PILL],
    [{}, CONTROLLER],
  ]) {
    const route = setup(options);
    assert.equal((await route.send(body)).status, 200);
    assert.equal(route.to("rapt_devices").length, 1);
    assert.equal(route.to("sg_readings").length, 0);
  }
});

test("unknown addresses and accounts without access write nothing", async () => {
  const route = setup();
  assert.equal((await route.send(PILL, "short")).status, 404);
  assert.equal((await route.send(PILL, "b".repeat(43))).status, 404);
  const denied = setup({ denied: Response.json({}, { status: 403 }) });
  assert.equal((await denied.send(PILL)).status, 403);
  assert.equal(route.writes.length + denied.writes.length, 0);
});

test("unreadable messages leave a description and no device", async () => {
  const route = setup();
  assert.equal((await route.send({ foo: "secret" })).status, 200);
  assert.equal((await route.send("{broken")).status, 200);
  assert.deepEqual(route.to("rapt_streams").map((write) => write.last_problem), ["foo: string", "not JSON"]);
  assert.equal(route.to("rapt_devices").length, 0);
  assert.equal((await route.send("x".repeat(20_000))).status, 413);
});

test("new devices stop at the limit while known ones keep working", async () => {
  const known = Array.from({ length: 50 }, (_, index) => ({ external_id: `d${index}` }));
  const full = setup({ known });
  await full.send(PILL);
  assert.equal(full.to("rapt_devices").length, 0);
  await full.send({ ...PILL, deviceId: "d3" });
  assert.equal(full.to("rapt_devices").length, 1);
});

test("a database failure asks RAPT to try again", async () => {
  for (const failOn of ["rapt_streams", "rapt_devices", "batches", "sg_readings"]) {
    assert.equal((await setup({ failOn }).send(PILL)).status, 503, failOn);
  }
});
