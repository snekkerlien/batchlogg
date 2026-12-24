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
const coldCrash = {};
new Function(
  "exports",
  "require",
  ts.transpileModule(
    readFileSync(new URL("../../../../../lib/brewing/coldCrash.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
  ).outputText
)(coldCrash, () => dryHopSchedule);

const ID = "11111111-1111-4111-8111-111111111111";
const BEER = {
  type: "Beer",
  status: "Sekundær",
  startdato: "2026-12-10",
  dry_hops: [{ name: "Citra", amount: "50", contact: "7" }],
};

function setup({ batch = {}, user = { id: "user-1" }, access = {}, updateError = null } = {}) {
  const writes = [];
  const serviceRole = {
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
    "@/lib/brewing/coldCrash": coldCrash,
    "@/lib/brewing/dryHopSchedule": dryHopSchedule,
    "@/lib/connect/batches": { ACTIVE_BATCH_STATUSES: ["Aktiv", "Sekundær"] },
  };
  const exports = {};
  runInNewContext(source, { exports, console: { error() {} }, require: (name) => modules[name] });
  const send = async (body) =>
    (await exports.PATCH(
      new Request("https://example.com", { method: "PATCH", body: JSON.stringify(body) }),
      { params: { id: ID } }
    )).status;
  return { send, writes };
}

const plan = { startDate: "2026-12-28", days: 2, temperature: 2 };
const saved = { ...plan, doneDate: null };

test("a cold crash can be planned, marked done, reopened and removed", async () => {
  const { send, writes } = setup({ batch: { cold_crash: saved } });
  assert.equal(await send({ plan }), 200);
  assert.equal(await send({ plan: { startDate: null, days: 3, temperature: null } }), 200);
  assert.equal(await send({ doneDate: "2026-01-02" }), 200);
  assert.equal(await send({ doneDate: null }), 200);
  assert.equal(await send({ plan: null }), 200);
  assert.deepEqual(JSON.parse(JSON.stringify(writes.map((write) => write.cold_crash))), [
    saved,
    { startDate: null, days: 3, temperature: null, doneDate: null },
    { ...saved, doneDate: "2026-01-02" },
    saved,
    null,
  ]);
});

test("a finished batch can only have its plan removed", async () => {
  const { send, writes } = setup({ batch: { status: "Ferdig", cold_crash: saved } });
  assert.equal(await send({ plan }), 409);
  assert.equal(await send({ doneDate: "2026-01-02" }), 409);
  assert.equal(await send({ plan: null }), 200);
  assert.equal(writes.length, 1);
});

test("invalid requests change nothing", async () => {
  for (const [options, body, status] of [
    [{}, {}, 400],
    [{}, { plan: "x" }, 400],
    [{}, { plan: { ...plan, startDate: "2026-02-30" } }, 400],
    [{}, { plan: { ...plan, startDate: "2026-12-09" } }, 400],
    [{}, { plan: { ...plan, days: 0 } }, 400],
    [{}, { plan: { ...plan, temperature: 50 } }, 400],
    [{ batch: { type: "Mead" } }, { plan: { ...plan, startDate: null } }, 400],
    [{}, { doneDate: "2999-01-01" }, 400],
    [{}, { doneDate: "2026-01-02" }, 409],
    [{ user: null }, { plan }, 401],
    [{ access: { error: "no", status: 404 } }, { plan }, 404],
    [{ updateError: { code: "PGRST204" } }, { plan }, 503],
  ]) {
    const { send, writes } = setup(options);
    assert.equal(await send(body), status, JSON.stringify([options, body]));
    assert.deepEqual(writes, []);
  }
});
