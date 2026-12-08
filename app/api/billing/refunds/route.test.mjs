import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function setup(user, queryResult, payments = { data: [], error: null }) {
  const calls = [];
  const serviceRole = {
    from(table) {
      const query = {};
      for (const method of ["select", "eq", "in", "order", "limit"]) {
        query[method] = (...args) => {
          calls.push({ table, method, args });
          return query;
        };
      }
      query.then = (resolve, reject) =>
        Promise.resolve(table === "feedback" ? queryResult : payments).then(resolve, reject);
      return query;
    },
  };

  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "next/server") {
        return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      }
      if (name === "@/lib/supabase/supabaseServerFinal") {
        return {
          supabaseServer: () => ({
            supabase: {
              auth: { getUser: async () => ({ data: { user }, error: null }) },
            },
            serviceRole,
          }),
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
  });
  return { ...exports, calls };
}

test("refund status lookup requires authentication", async () => {
  const api = setup(null, { data: [], error: null });
  const response = await api.GET();

  assert.equal(response.status, 401);
});

test("refund status lookup is restricted to the signed-in user's refund requests", async () => {
  const requests = [{ id: "refund-1", status: "pending", created_at: "2026-12-08T00:00:00Z" }];
  const api = setup({ id: "member-1" }, { data: requests, error: null });
  const response = await api.GET();

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { requests: [{ ...requests[0], payment: null }] });
  assert.ok(api.calls.some((call) => call.method === "eq" && call.args[0] === "user_id" && call.args[1] === "member-1"));
  assert.ok(api.calls.some((call) => call.method === "eq" && call.args[0] === "category" && call.args[1] === "refund_request"));
  assert.ok(api.calls.some((call) => call.table === "refund_request_payments" && call.method === "in" && call.args[1][0] === "refund-1"));
});

test("refund status includes only the selected payment's public details", async () => {
  const api = setup(
    { id: "member-1" },
    { data: [{ id: "refund-1", status: "pending", created_at: "2026-12-08" }], error: null },
    { data: [{ feedback_id: "refund-1", amount_paid: 499, currency: "usd", paid_at: "2026-12-01", stripe_refunded_amount: 200 }], error: null }
  );
  const response = await api.GET();
  const { requests } = await response.json();

  assert.deepEqual(requests[0].payment, { amount: 499, currency: "usd", paid_at: "2026-12-01", refunded_amount: 200 });
});

test("refund status reports payment detail lookup failures", async () => {
  const api = setup(
    { id: "member-1" },
    { data: [{ id: "refund-1" }], error: null },
    { data: null, error: { message: "database error" } }
  );
  const response = await api.GET();
  assert.equal(response.status, 500);
});
