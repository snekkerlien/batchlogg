import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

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

function setup({ accessStatus = 404 } = {}) {
  const calls = [];
  const serviceRole = {
    from(table) {
      return {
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
