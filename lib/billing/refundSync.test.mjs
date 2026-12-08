import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("./refundSync.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function setup({ summary, rows = [{ feedback_id: "request-1" }], emailSent = true, emailEnabled = "true" }) {
  const calls = [];
  const stripe = { refunds: { retrieve: async () => ({ charge: "ch_1" }) } };
  const serviceRole = { rpc: async (name, args) => { calls.push({ name, args }); return { data: rows, error: null }; } };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "./refundPayments") return { getChargeRefundSummary: async (_stripe, id) => {
        calls.push({ chargeId: id });
        return summary;
      } };
      if (name === "./refundStatusEmail") return { sendPendingRefundStatusEmails: async (_client, id) => {
        calls.push({ emailFor: id });
        return emailSent;
      } };
      throw new Error(`Unexpected import: ${name}`);
    },
    process: { env: { EMAIL_NOTIFICATIONS_ENABLED: emailEnabled } },
    Error,
  });
  return { ...exports, stripe, serviceRole, calls };
}

const summary = {
  charge: { id: "ch_1", payment_intent: "pi_1", livemode: false, amount_captured: 500 },
  refundedAmount: 200,
  pendingAmount: 300,
  latestStatus: "pending",
  latestRefundId: "re_1",
};

test("refund events reconcile live Stripe state and deliver status notifications", async () => {
  const api = setup({ summary });
  await api.syncRefundEvent(api.stripe, api.serviceRole, {
    type: "refund.updated", created: 123, livemode: false,
    data: { object: { charge: "ch_1" } },
  });
  const args = api.calls.find((call) => call.name === "sync_refund_payment").args;
  assert.equal(args.p_refunded_amount, 200);
  assert.equal(args.p_pending_amount, 300);
  assert.equal(args.p_latest_status, "pending");
  assert.equal(args.p_latest_refund_id, "re_1");
  assert.equal(args.p_event_created, 123);
  assert.equal(api.calls.find((call) => call.emailFor).emailFor, "request-1");
});

test("events retrieve a missing charge from the refund and reject mode mismatch", async () => {
  const api = setup({ summary });
  const event = { type: "refund.failed", created: 123, livemode: true, data: { object: { id: "re_1", charge: null } } };
  await assert.rejects(api.syncRefundEvent(api.stripe, api.serviceRole, event), /mode does not match/);
  assert.equal(api.calls[0].chargeId, "ch_1");
  assert.equal(api.calls.some((call) => call.name === "sync_refund_payment"), false);
});

test("enabled email failures cause webhook retry; disabled email does not", async () => {
  const event = { type: "charge.refunded", created: 123, livemode: false, data: { object: { id: "ch_1" } } };
  const enabled = setup({ summary, emailSent: false });
  await assert.rejects(enabled.syncRefundEvent(enabled.stripe, enabled.serviceRole, event), /retrying webhook/);
  const disabled = setup({ summary, emailSent: false, emailEnabled: "false" });
  await disabled.syncRefundEvent(disabled.stripe, disabled.serviceRole, event);
});
