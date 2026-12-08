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

function setup(user) {
  const calls = [];
  const profile = { stripe_customer_id: "cus_123", stripe_subscription_id: "sub_123" };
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
            supabase: { auth: { getUser: async () => ({ data: { user }, error: null }) } },
            serviceRole: {
              from: (table) => ({
                select() { return this; },
                eq(field, value) { calls.push({ field, value }); return this; },
                maybeSingle: async () => ({ data: profile, error: null }),
                range: async () => ({ data: table === "refund_request_payments" ? [{ stripe_invoice_payment_id: "inpay_123" }] : [], error: null }),
              }),
            },
          }),
        };
      }
      if (name === "@/lib/billing/stripe") return { getStripeClient: () => ({}) };
      if (name === "@/lib/billing/refundPayments") {
        return {
          listRefundPayments: async (_stripe, userId, billingProfile) => {
            calls.push({ userId, billingProfile });
            return [{ id: "inpay_123", amount: 499, currency: "usd", paidAt: 1700000000 }];
          },
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
  });
  return { ...exports, calls, profile };
}

test("payment selection requires authentication", async () => {
  const api = setup(null);
  assert.equal((await api.GET()).status, 401);
  assert.equal(api.calls.length, 0);
});

test("payment selection uses the authenticated user's billing profile", async () => {
  const api = setup({ id: "user-1" });
  const response = await api.GET();
  assert.equal(response.status, 200);
  assert.equal(api.calls[0].field, "id");
  assert.equal(api.calls[0].value, "user-1");
  assert.equal(api.calls[1].userId, "user-1");
  assert.equal(api.calls[1].billingProfile, api.profile);
  const payment = (await response.json()).payments[0];
  assert.equal(payment.id, "inpay_123");
  assert.equal(payment.existingRequest, true);
});
