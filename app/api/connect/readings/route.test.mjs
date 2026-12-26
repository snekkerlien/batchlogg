import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as raptStream from "../../../../lib/connect/raptStream.ts";
import * as deviceLinks from "../../../../lib/connect/deviceLinks.ts";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function compile(url) {
  return ts.transpileModule(readFileSync(url, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

const routeSource = compile(new URL("./route.ts", import.meta.url));
const readingsModule = {};
runInNewContext(compile(new URL("../../../../lib/connect/readings.ts", import.meta.url)), {
  exports: readingsModule,
});

const OWN_BATCH = "8f14e45f-ceea-4e7a-9b5b-3b6a1c2d4e5f";
const OTHER_BATCH = "9f14e45f-ceea-4e7a-9b5b-3b6a1c2d4e5f";

function reading(id, batchId) {
  return {
    id,
    batchId,
    sg: 1.012,
    temperatureC: 19.5,
    recordedAt: new Date(Date.now() - 60_000).toISOString(),
    device: { externalId: "tilt-red", kind: "tilt", transport: "bluetooth", name: "Red Tilt" },
  };
}

function setup({ accessStatus = 404, links = [] } = {}) {
  const calls = [];
  const serviceRole = {
    async rpc(name, args) {
      calls.push({ rpc: name, args });
      return { data: true, error: null };
    },
    from(table) {
      const linkQuery = {
        in: () => linkQuery,
        order: () => linkQuery,
        limit: async () => ({ data: links, error: null }),
      };
      return {
        select: () => linkQuery,
        upsert(rows, options) {
          calls.push({ table, rows, options });
          const query = {
            select: () => query,
            then: (resolve) =>
              resolve(
                table === "connect_devices"
                  ? { data: [{ id: "device-1", external_id: "tilt-red" }], error: null }
                  : { data: null, error: null }
              ),
          };
          return query;
        },
      };
    },
  };
  const exports = {};
  runInNewContext(routeSource, {
    exports,
    console: { error() {} },
    require(name) {
      if (name === "next/server") {
        return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      }
      if (name === "@/lib/supabase/supabaseServerFinal") {
        return { supabaseServer: () => ({ serviceRole }) };
      }
      if (name === "@/lib/connect/auth") {
        return {
          authenticateConnectRequest: async () => ({
            auth: { userId: "user-1", sessionId: "session-1", computerName: "PC" },
          }),
        };
      }
      if (name === "@/lib/connect/readings") return readingsModule;
      if (name === "@/lib/connect/deviceLinks") return deviceLinks;
      if (name === "@/lib/connect/raptStream") return raptStream;
      if (name === "@/lib/brewing/sgBatchAccess") {
        return {
          getAccessibleBatches: async (_client, _userId, [batchId]) =>
            batchId === OWN_BATCH
              ? { batches: [{ id: batchId }] }
              : { error: "One or more batches were not found", status: accessStatus },
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { POST: exports.POST, calls };
}

function upload(readings) {
  return new Request("https://batchlogg.test/api/connect/readings", {
    method: "POST",
    body: JSON.stringify({ readings }),
  });
}

test("stores accessible readings idempotently and rejects other batches", async () => {
  const { POST, calls } = setup();
  const response = await POST(
    upload([
      reading("1c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", OWN_BATCH),
      reading("2c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", OTHER_BATCH),
    ])
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    accepted: ["1c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b"],
    rejected: [{ id: "2c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", reason: "batch_not_found" }],
  });

  const insert = calls.find((call) => call.table === "sg_readings");
  assert.deepEqual(JSON.parse(JSON.stringify(insert.options)), {
    onConflict: "client_reading_id",
    ignoreDuplicates: true,
  });
  assert.equal(insert.rows.length, 1);
  assert.equal(insert.rows[0].source, "connect");
  assert.equal(insert.rows[0].connect_device_id, "device-1");
  assert.equal(insert.rows[0].temperature_c, 19.5);
});

test("asks Connect to retry when batch access cannot be checked", async () => {
  const { POST, calls } = setup({ accessStatus: 500 });
  const response = await POST(upload([reading("2c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", OTHER_BATCH)]));
  assert.equal(response.status, 503);
  assert.equal(calls.length, 0);
});

const ID = "3c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b";
const link = (batch_id, ended_at = null) => ({
  device_id: "device-1",
  batch_id,
  started_at: "2026-01-01T00:00:00+00:00",
  ended_at,
});
const stored = (calls) =>
  JSON.parse(JSON.stringify(calls.find((call) => call.table === "sg_readings")?.rows ?? []));
const savedDevice = (calls) => calls.find((call) => call.table === "connect_devices").rows[0];

test("a device without a batch is saved, but its reading is not logged", async () => {
  const { POST, calls } = setup();
  const response = await POST(upload([reading(ID)]));
  assert.deepEqual(await response.json(), { accepted: [ID], rejected: [] });
  assert.equal(savedDevice(calls).latest_sg, 1.012);
  assert.equal(savedDevice(calls).managed_by_computer, false);
  assert.deepEqual(stored(calls), []);
  assert.equal(calls.some((call) => call.rpc), false);
});

test("a temperature controller saves its temperature and target, and never a gravity", async () => {
  const { sg: _sg, ...temperature } = reading(ID);
  const controller = {
    ...temperature,
    targetTemperatureC: 18,
    device: { externalId: "tilt-red", kind: "inkbird", transport: "wifi", name: "Fridge" },
  };
  const { POST, calls } = setup({ links: [link(OWN_BATCH)] });
  const response = await POST(upload([controller, { ...controller, id: OWN_BATCH, temperatureC: null }]));
  assert.deepEqual(await response.json(), {
    accepted: [ID],
    rejected: [{ id: OWN_BATCH, reason: "invalid_sg" }],
  });
  assert.equal(savedDevice(calls).latest_sg, null);
  assert.equal(savedDevice(calls).target_temperature_c, 18);
  assert.deepEqual(stored(calls), []);
  const [row] = calls.find((call) => call.table === "batch_temperatures").rows;
  assert.equal(row.batch_id, OWN_BATCH);
  assert.equal(row.device_name, "Fridge");
  assert.equal(row.temperature_c, 19.5);
});

test("readings go to the batch chosen in Batchlogg, unless the user has lost access to it", async () => {
  const own = setup({ links: [link(OWN_BATCH)] });
  await own.POST(upload([reading(ID)]));
  assert.deepEqual(stored(own.calls).map((row) => row.batch_id), [OWN_BATCH]);

  const lost = setup({ links: [link(OTHER_BATCH)] });
  assert.deepEqual((await (await lost.POST(upload([reading(ID)]))).json()).accepted, [ID]);
  assert.deepEqual(stored(lost.calls), []);
});

test("the batch chosen before an update is copied once", async () => {
  const updated = { ...reading(ID), initialBatchId: OWN_BATCH };
  const first = setup();
  await first.POST(upload([updated]));
  const call = first.calls.find((item) => item.rpc);
  assert.equal(call.args.p_batch_id, OWN_BATCH);
  assert.equal(call.args.p_started_at, updated.recordedAt);
  assert.deepEqual(stored(first.calls).map((row) => row.batch_id), [OWN_BATCH]);

  // Disconnected in Batchlogg since, so the old choice no longer counts.
  const later = setup({ links: [link(OWN_BATCH, "2026-01-02T00:00:00+00:00")] });
  await later.POST(upload([updated]));
  assert.equal(later.calls.some((item) => item.rpc), false);
  assert.deepEqual(stored(later.calls), []);

  const denied = setup();
  await denied.POST(upload([{ ...reading(ID), initialBatchId: OTHER_BATCH }]));
  assert.equal(denied.calls.some((item) => item.rpc), false);
});

test("older Connect versions keep choosing the batch", async () => {
  const { POST, calls } = setup({ links: [link(OTHER_BATCH)] });
  await POST(upload([reading(ID, OWN_BATCH)]));
  assert.equal(savedDevice(calls).managed_by_computer, true);
  assert.equal(calls.find((call) => call.rpc).args.p_batch_id, OWN_BATCH);
  assert.deepEqual(stored(calls).map((row) => row.batch_id), [OWN_BATCH]);
});
