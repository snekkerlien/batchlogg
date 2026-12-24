import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("./feedback.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

const payment = {
  customerId: "cus_123",
  subscriptionId: "sub_123",
  invoiceId: "in_123",
  invoicePaymentId: "inpay_123",
  paymentIntentId: "pi_123",
  chargeId: "ch_123",
  amount: 499,
  currency: "usd",
  paidAt: 1700000000,
  livemode: false,
  refundedAmount: 0,
  latestRefundId: null,
  latestStatus: null,
};

function setup({ user = { id: "member-1", email: "member@example.test" }, paymentError, insertError = null, syncError = false } = {}) {
  const calls = [];
  const profile = { username: "member", stripe_customer_id: "cus_123", stripe_subscription_id: "sub_123" };
  const serviceRole = {
    from() {
      return {
        select() { return this; },
        update(value) { calls.push({ update: value }); return this; },
        eq() { return this; },
        then(resolve, reject) { return Promise.resolve({ error: null }).then(resolve, reject); },
        maybeSingle: async () => ({ data: profile, error: null }),
      };
    },
    rpc(name, args) {
      calls.push({ name, args });
      return {
        single: async () => ({
          data: { id: "feedback-1", status: "pending", created_at: "2026-12-08" },
          error: insertError,
        }),
      };
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "@/lib/supabase/supabaseServerFinal") {
        return {
          supabaseServer: () => ({
            supabase: { auth: { getUser: async () => ({ data: { user } }) } },
            serviceRole,
          }),
        };
      }
      if (name === "@/lib/community/feedbackLimits") return { FEEDBACK_MESSAGE_MAX_LENGTH: 3000 };
      if (name === "@/lib/notifications/email") return { sendStaffNotification: async () => {} };
      if (name === "@/lib/billing/stripe") return { getStripeClient: () => ({}) };
      if (name === "@/lib/billing/refundSync") {
        return { syncRefundCharge: async () => {
          calls.push({ name: "reconcile" });
          if (syncError) throw new Error("Stripe unavailable");
        } };
      }
      if (name === "@/lib/billing/refundPayments") {
        return {
          RefundPaymentUnavailableError: class RefundPaymentUnavailableError extends Error {},
          getRefundPaymentDetails: async (_stripe, userId, billingProfile, paymentId) => {
            calls.push({ userId, billingProfile, paymentId });
            if (paymentError) throw new Error(paymentError);
            return payment;
          },
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
    Date,
  });
  return { ...exports, calls };
}

function form(paymentId = "inpay_123") {
  return new Map([["message", "Please review this payment"], ["payment_id", paymentId]]);
}

test("refund requests save verified Stripe identifiers and payment details atomically", async () => {
  const api = setup();
  const result = await api.submitRefundRequest(form());

  assert.equal(api.calls[0].userId, "member-1");
  assert.equal(api.calls[0].paymentId, "inpay_123");
  assert.equal(api.calls[1].name, "create_refund_request");
  assert.equal(api.calls[1].args.p_customer_id, "cus_123");
  assert.equal(api.calls[1].args.p_subscription_id, "sub_123");
  assert.equal(api.calls[1].args.p_invoice_id, "in_123");
  assert.equal(api.calls[1].args.p_invoice_payment_id, "inpay_123");
  assert.equal(api.calls[1].args.p_payment_intent_id, "pi_123");
  assert.equal(api.calls[1].args.p_charge_id, "ch_123");
  assert.equal(api.calls[1].args.p_amount_paid, 499);
  assert.equal(api.calls[2].name, "reconcile");
  assert.equal(result.request.payment.amount, 499);
});

test("refund requests cannot save another user's payment", async () => {
  const api = setup({ paymentError: "The selected payment does not belong to this account" });
  await assert.rejects(api.submitRefundRequest(form()), /does not belong/);
  assert.equal(api.calls.some((call) => call.name === "create_refund_request"), false);
});

test("refund requests require a valid payment and an authenticated user", async () => {
  const api = setup();
  await assert.rejects(api.submitRefundRequest(form("not-a-payment")), /valid payment/);
  assert.equal(api.calls.length, 0);

  const anonymous = setup({ user: null });
  await assert.rejects(anonymous.submitRefundRequest(form()), /Authentication required/);
  assert.equal(anonymous.calls.length, 0);
});

test("duplicate requests are reported without reconciling or creating another request", async () => {
  const api = setup({ insertError: { code: "23505" } });
  const result = await api.submitRefundRequest(form());
  assert.equal(result.error, "duplicate");
  assert.equal(api.calls.some((call) => call.name === "reconcile"), false);
});

test("a reconciliation failure preserves the saved request and flags staff", async () => {
  const api = setup({ syncError: true });
  const result = await api.submitRefundRequest(form());
  assert.equal(result.request.id, "feedback-1");
  assert.equal(result.syncFailed, true);
  assert.match(api.calls.find((call) => call.update).update.stripe_sync_issue, /failed/);
});

function setupMessage(insertErrors = []) {
  const inserts = [];
  const emails = [];
  const serviceRole = {
    from: () => ({
      insert: async (row) => {
        inserts.push(row);
        return { error: insertErrors.shift() ?? null };
      },
    }),
  };
  const profiles = {
    select() { return this; },
    eq() { return this; },
    maybeSingle: async () => ({ data: { username: "member" }, error: null }),
  };
  const modules = {
    "@/lib/community/feedbackLimits": { FEEDBACK_MESSAGE_MAX_LENGTH: 3000 },
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({
        serviceRole,
        supabase: {
          auth: { getUser: async () => ({ data: { user: { id: "member-1", email: "member@example.test" } } }) },
          from: () => profiles,
        },
      }),
    },
    "@/lib/notifications/email": { sendStaffNotification: async (_client, email) => { emails.push(email); } },
  };
  const exports = {};
  runInNewContext(compiled, { exports, console: { error() {} }, require: (name) => modules[name] ?? {} });
  const send = (fields) => {
    const formData = new FormData();
    for (const [key, value] of Object.entries({ category: "bug", message: "It broke", ...fields })) {
      formData.set(key, value);
    }
    return exports.submitFeedback(formData);
  };
  return { send, inserts, emails };
}

test("messages save which app they are about and name it in the email", async () => {
  const { send, inserts, emails } = setupMessage();
  await send({ product: "connect" });
  assert.equal(inserts[0].product, "connect");
  assert.equal(emails[0].subject, "New Batchlogg Connect bug submission");
  assert.match(emails[0].text, /^About: Batchlogg Connect\n/);
});

test("messages that are too long or sent too often are not saved or emailed", async () => {
  const long = setupMessage();
  await assert.rejects(long.send({ product: "connect", message: "a".repeat(3001) }), /between 3 and 3000/);
  assert.deepEqual(long.inserts, []);

  const often = setupMessage([{ code: "P0001", message: "feedback rate limit exceeded" }]);
  assert.equal((await often.send({ product: "connect" })).error, "rate_limited");
  assert.equal(often.inserts.length, 1);
  assert.deepEqual(often.emails, []);
});

test("messages without a valid app are rejected", async () => {
  for (const fields of [{}, { product: "" }, { product: "other" }]) {
    const { send, inserts } = setupMessage();
    await assert.rejects(send(fields), /Choose Batchlogg or Batchlogg Connect/);
    assert.deepEqual(inserts, []);
  }
});

test("messages are still saved while the product column is missing, but other errors are reported", async () => {
  const missing = setupMessage([{ code: "PGRST204", message: "no column" }]);
  await missing.send({ product: "batchlogg" });
  assert.equal(missing.inserts.length, 2);
  assert.equal("product" in missing.inserts[1], false);
  assert.equal(missing.emails.length, 1);

  const failed = setupMessage([{ code: "XX000", message: "down" }]);
  await assert.rejects(failed.send({ product: "batchlogg" }), /down/);
  assert.equal(failed.inserts.length, 1);
});
