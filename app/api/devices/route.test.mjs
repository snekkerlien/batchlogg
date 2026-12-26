import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { isUuid } from "../../../lib/connect/readings.ts";

const ts = createRequire(import.meta.url)("typescript");
const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const ID = "11111111-1111-4111-8111-111111111111";
const BATCH = "21111111-1111-4111-8111-111111111111";

function setup({
  user = { id: "user-1" },
  denied = null,
  device = { id: ID, hidden: false, managed_by_computer: false },
  status = "Aktiv",
  access = {},
} = {}) {
  const calls = [];
  const serviceRole = {
    async rpc(name, args) {
      calls.push([name, args.p_user_id, args.p_batch_id]);
      return { data: true, error: null };
    },
    from(table) {
      const filters = {};
      const data = table === "batches" ? { status } : table === "brewcam_sessions" ? [{ id: "session" }] : device;
      const result = () => ({ data, error: null });
      const query = {
        select: () => query,
        eq: (key, value) => {
          filters[key] = value;
          return query;
        },
        update: (values) => {
          calls.push([table, values, filters]);
          return query;
        },
        maybeSingle: async () => result(),
        then: (resolve) => resolve(result()),
      };
      return query;
    },
  };
  const modules = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({ serviceRole, supabase: { auth: { getUser: async () => ({ data: { user } }) } } }),
    },
    "@/lib/brewing/sgBatchAccess": { getAccessibleBatches: async () => access },
    "@/lib/connect/auth": { checkConnectAccess: async () => denied },
    "@/lib/connect/batches": { ACTIVE_BATCH_STATUSES: ["Aktiv"] },
    "@/lib/connect/devices": {
      loadUserDevices: async () => ({ devices: [], batches: [{ id: BATCH, name: "IPA" }] }),
      loadOtherBatchDevices: async (_client, _user, batch) => [batch.name],
      saveLatestReading: async (_client, source, id, batchId) => calls.push(["latest", source, id, batchId]),
    },
    "@/lib/connect/readings": { isUuid },
    "@/lib/brewcam/signal": {
      confirmUserCameras: async () => {},
      signalConnect: async (ids) => calls.push(["signal", ...ids]),
    },
  };
  const exports = {};
  runInNewContext(source, { exports, URL, console: { error() {} }, require: (name) => modules[name] });
  const send = async (body) =>
    (await exports.PATCH(new Request("https://example.com", { method: "PATCH", body: JSON.stringify(body) }))).status;
  return { GET: exports.GET, send, calls };
}

test("a device can be connected to a batch and disconnected", async () => {
  const { send, calls } = setup();
  assert.equal(await send({ source: "connect", id: ID, batchId: BATCH }), 200);
  assert.equal(await send({ source: "connect", id: ID, batchId: null }), 200);
  assert.deepEqual(calls, [
    ["set_connect_device_batch", "user-1", BATCH],
    ["latest", "connect", ID, BATCH],
    ["set_connect_device_batch", "user-1", null],
  ]);

  const rapt = setup();
  assert.equal(await rapt.send({ source: "rapt", id: ID, batchId: BATCH }), 200);
  assert.equal(rapt.calls[0][0], "rapt_devices");
  assert.equal(rapt.calls[0][2].user_id, "user-1");
});

test("a camera can be moved between batches without saving a reading", async () => {
  const { send, calls } = setup();
  assert.equal(await send({ source: "camera", id: ID, batchId: BATCH }), 200);
  assert.equal(await send({ source: "camera", id: ID, hidden: true }), 400);
  assert.deepEqual(calls, [["set_brewcam_camera_batch", "user-1", BATCH], ["signal", "session"]]);
});

test("a device can be hidden", async () => {
  const { send, calls } = setup();
  assert.equal(await send({ source: "connect", id: ID, hidden: true }), 200);
  assert.equal(calls[0][1].hidden, true);
});

test("invalid requests change nothing", async () => {
  const connect = { source: "connect", id: ID, batchId: BATCH };
  for (const [options, body, status] of [
    [{}, {}, 400],
    [{}, { source: "connect", id: ID }, 400],
    [{}, { ...connect, id: "x" }, 400],
    [{}, { source: "rapt", id: ID, hidden: true }, 400],
    [{ user: null }, connect, 401],
    [{ denied: Response.json({}, { status: 403 }) }, connect, 403],
    [{ device: null }, connect, 404],
    [{ access: { error: "no", status: 404 } }, connect, 404],
    [{ status: "finished" }, connect, 409],
    [{ device: { id: ID, managed_by_computer: true } }, connect, 409],
  ]) {
    const { send, calls } = setup(options);
    assert.equal(await send(body), status, JSON.stringify([options, body]));
    assert.deepEqual(calls, []);
  }
});

test("devices from other brewers are only listed for a batch the user can use", async () => {
  const others = async (batchId) =>
    (await (await setup().GET(new Request(`https://example.com/?batchId=${batchId}`))).json()).others;
  assert.deepEqual(await others(BATCH), ["IPA"]);
  assert.deepEqual(await others(ID), []);
});
