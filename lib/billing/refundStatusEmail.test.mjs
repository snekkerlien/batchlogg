import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("./refundStatusEmail.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function setup({ providerOk = true, enabled = "true" } = {}) {
  const updates = [];
  const sends = [];
  const notifications = [
    { id: "n1", recipient_id: "member-1", status: "approved" },
    { id: "n2", recipient_id: "member-1", status: "refunded" },
  ];
  const serviceRole = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "member@example.test" } }, error: null }) } },
    from(table) {
      const query = {};
      query.select = () => query;
      query.is = () => query;
      query.eq = (field, value) => {
        if (table === "refund_status_notifications" && query.updateValue) updates.push({ field, value, update: query.updateValue });
        return query;
      };
      query.order = async () => ({ data: notifications, error: null });
      query.maybeSingle = async () => ({ data: { preferred_language: "en" }, error: null });
      query.update = (value) => { query.updateValue = value; return query; };
      query.then = (resolve, reject) => Promise.resolve({ error: null }).then(resolve, reject);
      return query;
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports, Date, Error,
    console: { error() {} },
    process: { env: { EMAIL_NOTIFICATIONS_ENABLED: enabled, RESEND_API_KEY: "test", RESEND_FROM_EMAIL: "sender@example.test" } },
    fetch: async (_url, options) => { sends.push(options); return { ok: providerOk, status: 503 }; },
    require(name) {
      if (name === "@/lib/i18n/messages") return { getMessage: (_language, key) => key, loadLanguage: async () => {} };
      if (name === "@/lib/i18n/language") return { isSiteLanguage: () => true };
      if (name === "./refundStatus") return {
        isRefundRequestStatus: () => true,
        REFUND_STATUS_LABELS: { approved: "Approved", refunded: "Refunded" },
      };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { ...exports, serviceRole, updates, sends };
}

test("status emails are sent in order with stable idempotency keys", async () => {
  const api = setup();
  assert.equal(await api.sendPendingRefundStatusEmails(api.serviceRole, "request-1"), true);
  assert.deepEqual(api.sends.map((send) => send.headers["Idempotency-Key"]), ["refund-status/n1", "refund-status/n2"]);
  assert.equal(api.updates.length, 2);
  assert.ok(api.updates.every((entry) => entry.update.email_sent_at));
});

test("a failed delivery stays unsent and blocks later status emails until retry", async () => {
  const api = setup({ providerOk: false });
  assert.equal(await api.sendPendingRefundStatusEmails(api.serviceRole, "request-1"), false);
  assert.equal(api.sends.length, 1);
  assert.equal(api.updates[0].value, "n1");
  assert.match(api.updates[0].update.email_error, /503/);
});

test("disabled email is recorded as unsent without contacting the provider", async () => {
  const api = setup({ enabled: "false" });
  assert.equal(await api.sendPendingRefundStatusEmails(api.serviceRole, "request-1"), false);
  assert.equal(api.sends.length, 0);
  assert.match(api.updates[0].update.email_error, /disabled/);
});
