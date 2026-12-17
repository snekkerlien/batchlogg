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
const raptModule = {};
runInNewContext(compile(new URL("../../../../../lib/connect/rapt.ts", import.meta.url)), {
  exports: raptModule,
});

const USER_BATCH = "8f14e45f-ceea-4e7a-9b5b-3b6a1c2d4e5f";
const CONTROLLER_ID = "123e4567-e89b-12d3-a456-426614174000";

function setup({ existing = null, accessible = true, status = "Aktiv" } = {}) {
  const calls = [];
  const serviceRole = {
    from(table) {
      const filters = {};
      let action = "select";
      let payload;
      const query = {
        select() { return query; },
        eq(field, value) { filters[field] = value; return query; },
        order() { return query; },
        maybeSingle: async () => ({
          data: table === "batches" ? (accessible ? { status } : null) : existing,
          error: null,
        }),
        update(values) { action = "update"; payload = values; return query; },
        insert(values) { action = "insert"; payload = values; return query; },
        delete() { action = "delete"; return query; },
        then(resolve, reject) {
          const result = { data: [], error: null };
          calls.push({ table, action, filters, payload });
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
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
      if (name === "@/lib/brewing/sgBatchAccess") {
        return {
          getAccessibleBatches: async () => accessible
            ? { batches: [{ id: USER_BATCH }] }
            : { error: "One or more batches were not found", status: 404 },
        };
      }
      if (name === "@/lib/connect/rapt") return raptModule;
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { POST: exports.POST, calls };
}

function request(batchId = USER_BATCH) {
  return new Request("https://batchlogg.test/api/connect/rapt/assignments", {
    method: "POST",
    body: JSON.stringify({
      controller: {
        id: CONTROLLER_ID,
        name: "KL22927",
        serialNumber: "KL22927",
        connectionState: "Connected",
        temperature: 18.5,
        targetTemperature: 19,
        tempUnit: "C",
        lastActivityTime: "2026-12-17T22:00:00Z",
      },
      batchId,
    }),
  });
}

test("refuses controller assignments to batches the user cannot access", async () => {
  const { POST, calls } = setup({ accessible: false });
  const response = await POST(request());
  assert.equal(response.status, 404);
  assert.equal(calls.some((call) => call.action === "insert" || call.action === "update"), false);
});

test("only assigns controllers to active batches", async () => {
  const { POST, calls } = setup({ status: "Finished" });
  const response = await POST(request());
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.action === "insert" || call.action === "update"), false);
});

test("stores a temperature snapshot separately for an accessible active batch", async () => {
  const { POST, calls } = setup();
  const response = await POST(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  const insert = calls.find((call) => call.table === "rapt_temperature_assignments");
  assert.equal(insert.action, "insert");
  assert.equal(insert.payload.controller_id, CONTROLLER_ID);
  assert.equal(insert.payload.batch_id, USER_BATCH);
  assert.equal(insert.payload.temperature, 18.5);
  assert.equal(Object.hasOwn(insert.payload, "gravity"), false);
  assert.equal(Object.hasOwn(insert.payload, "api_secret"), false);
});

test("prevents a controller assigned to another user from being reassigned", async () => {
  const { POST, calls } = setup({ existing: { user_id: "user-2" } });
  const response = await POST(request());
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.action === "insert" || call.action === "update"), false);
});
