import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("./refundPayments.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports, Map, Error });
const userId = "11111111-1111-1111-1111-111111111111";
const profile = { stripe_customer_id: "cus_current", stripe_subscription_id: "sub_current" };
const current = { id: "sub_current", customer: "cus_current", metadata: {} };
const historic = { id: "sub_historic", customer: "cus_historic", metadata: { user_id: userId } };
const other = { id: "sub_other", customer: "cus_other", metadata: { user_id: "other-user" } };
const payment = {
  id: "inpay_123",
  invoice: "in_123",
  status: "paid",
  amount_paid: 499,
  currency: "usd",
  livemode: false,
  status_transitions: { paid_at: 1700000000 },
  payment: { type: "payment_intent", payment_intent: "pi_123" },
};

function stripeFor(subscription = historic) {
  const calls = [];
  return {
    calls,
    subscriptions: {
      search: () => [historic, other],
      retrieve: async (id) => {
        if (id === "sub_current") return current;
        return subscription;
      },
    },
    invoices: {
      list: ({ subscription: id }) => {
        calls.push(id);
        return [{ id: `in_${id}` }];
      },
      retrieve: async () => ({
        customer: subscription.customer,
        parent: { subscription_details: { subscription: subscription.id } },
      }),
    },
    invoicePayments: {
      list: ({ invoice }) => invoice === "in_sub_historic"
        ? [payment, { ...payment, id: "inpay_zero", amount_paid: 0 }]
        : [],
      retrieve: async () => payment,
    },
    paymentIntents: {
      retrieve: async () => ({ latest_charge: "ch_123" }),
    },
    charges: {
      retrieve: async (id) => ({ id, amount_captured: 499 }),
    },
    refunds: {
      list: () => [],
    },
  };
}

test("lists paid payments from historic owned and current linked subscriptions only", async () => {
  const stripe = stripeFor();
  const payments = await exports.listRefundPayments(stripe, userId, profile);
  assert.deepEqual(stripe.calls, ["sub_historic", "sub_current"]);
  assert.equal(payments.length, 1);
  assert.equal(payments[0].id, "inpay_123");
  assert.equal(payments[0].amount, 499);
});

test("captures verified invoice, payment intent and charge details", async () => {
  const result = await exports.getRefundPaymentDetails(stripeFor(), userId, profile, "inpay_123");
  assert.equal(result.customerId, "cus_historic");
  assert.equal(result.subscriptionId, "sub_historic");
  assert.equal(result.invoiceId, "in_123");
  assert.equal(result.invoicePaymentId, "inpay_123");
  assert.equal(result.paymentIntentId, "pi_123");
  assert.equal(result.chargeId, "ch_123");
  assert.equal(result.amount, 499);
  assert.equal(result.livemode, false);
});

test("rejects a payment belonging to another user's subscription", async () => {
  await assert.rejects(
    exports.getRefundPaymentDetails(stripeFor(other), userId, profile, "inpay_123"),
    /does not belong/
  );
});

test("rejects unpaid and zero-value invoice payments", async () => {
  for (const invalid of [{ ...payment, status: "open" }, { ...payment, amount_paid: 0 }]) {
    const stripe = stripeFor();
    stripe.invoicePayments.retrieve = async () => invalid;
    await assert.rejects(
      exports.getRefundPaymentDetails(stripe, userId, profile, "inpay_123"),
      /not a paid invoice payment/
    );
  }
});

test("supports a direct charge when there is no payment intent", async () => {
  const stripe = stripeFor();
  stripe.invoicePayments.retrieve = async () => ({
    ...payment,
    payment: { type: "charge", charge: "ch_direct" },
  });
  const result = await exports.getRefundPaymentDetails(stripe, userId, profile, "inpay_123");
  assert.equal(result.chargeId, "ch_direct");
  assert.equal(result.paymentIntentId, null);
});

test("payments with pending or full refunds are not eligible for new requests", async () => {
  for (const status of ["pending", "succeeded"]) {
    const stripe = stripeFor();
    stripe.refunds.list = () => [{ status, amount: 499, created: 1 }];
    const payments = await exports.listRefundPayments(stripe, userId, profile);
    assert.equal(payments[0].selectable, false);
    await assert.rejects(exports.getRefundPaymentDetails(stripe, userId, profile, "inpay_123"));
  }
});

test("partial refunds retain only the remaining refundable amount", async () => {
  const stripe = stripeFor();
  stripe.refunds.list = () => [{ status: "succeeded", amount: 200, created: 1 }];
  const payments = await exports.listRefundPayments(stripe, userId, profile);
  assert.equal(payments[0].selectable, true);
  assert.equal(payments[0].refundedAmount, 200);
  const result = await exports.getRefundPaymentDetails(stripe, userId, profile, "inpay_123");
  assert.equal(result.refundedAmount, 200);
});

test("shared charges require manual verification", async () => {
  const stripe = stripeFor();
  stripe.charges.retrieve = async () => ({ amount_captured: 998 });
  const payments = await exports.listRefundPayments(stripe, userId, profile);
  assert.equal(payments[0].selectable, false);
  await assert.rejects(exports.getRefundPaymentDetails(stripe, userId, profile, "inpay_123"), /manual verification/);
});
