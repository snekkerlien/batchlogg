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

const CONTROLLER_ID = "123e4567-e89b-12d3-a456-426614174000";

function setup({ updated = true } = {}) {
  const calls = [];
  const serviceRole = {
    from(table) {
      const filters = {};
      let payload;
      let timestampFilter = null;
      const query = {
        update(values) { payload = values; return query; },
        eq(field, value) { filters[field] = value; return query; },
        or(value) { timestampFilter = value; return query; },
        is(field, value) { timestampFilter = `${field}.is.${value}`; return query; },
        select() { return query; },
        then(resolve, reject) {
          calls.push({ table, filters, payload, timestampFilter });
          return Promise.resolve({
            data: updated ? [{ controller_id: CONTROLLER_ID }] : [],
            error: null,
          }).then(resolve, reject);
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
      if (name === "@/lib/connect/rapt") return raptModule;
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { POST: exports.POST, calls };
}

function request() {
  return new Request("https://batchlogg.test/api/connect/rapt/telemetry", {
    method: "POST",
    body: JSON.stringify({
      controllers: [{
        id: CONTROLLER_ID,
        name: "KL22927",
        serialNumber: "KL22927",
        connectionState: "Connected",
        temperature: 18.5,
        targetTemperature: 19,
        tempUnit: "C",
        lastActivityTime: "2026-12-17T22:00:00Z",
      }],
    }),
  });
}

test("uploads only temperature snapshots for the signed-in Connect account", async () => {
  const { POST, calls } = setup();
  const response = await POST(request());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { accepted: [CONTROLLER_ID], ignored: [] });
  assert.equal(calls[0].table, "rapt_temperature_assignments");
  assert.equal(calls[0].filters.controller_id, CONTROLLER_ID);
  assert.equal(calls[0].filters.user_id, "user-1");
  assert.match(calls[0].timestampFilter, /last_activity_at\.lte\./);
  assert.equal(calls[0].payload.temperature, 18.5);
  assert.equal(Object.hasOwn(calls[0].payload, "gravity"), false);
  assert.equal(Object.hasOwn(calls[0].payload, "api_secret"), false);
});

test("reports snapshots ignored by the monotonic telemetry timestamp guard", async () => {
  const { POST } = setup({ updated: false });
  const response = await POST(request());
  assert.deepEqual(await response.json(), { accepted: [], ignored: [CONTROLLER_ID] });
});
