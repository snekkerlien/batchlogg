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

function setup(feedbackRows) {
  const calls = [];
  const auditEvents = [];
  const serviceRole = {
    from(table) {
      const query = {};
      for (const method of ["select", "update", "eq"]) {
        query[method] = (...args) => {
          calls.push({ table, method, args });
          return query;
        };
      }
      query.maybeSingle = () => Promise.resolve(feedbackRows.shift());
      return query;
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "next/server") {
        return {
          NextResponse: {
            json: (body, options) => Response.json(body, options),
            redirect: (url, status = 307) => new Response(null, { status, headers: { location: String(url) } }),
          },
        };
      }
      if (name === "@/lib/supabase/supabaseServerFinal") {
        return {
          supabaseServer: () => ({
            supabase: { auth: { getUser: async () => ({ data: { user: { id: "admin" } } }) } },
            serviceRole,
          }),
        };
      }
      if (name === "@/lib/auth/permissions") {
        return {
          getMembershipRole: async () => "admin",
          hasPermission: () => true,
        };
      }
      if (name === "@/lib/admin/auditLog") {
        return {
          writeAdminAuditEvent: async (_serviceRole, event) => {
            auditEvents.push(event);
            return true;
          },
        };
      }
      if (name === "@/lib/billing/refundStatusEmail") {
        return { sendPendingRefundStatusEmails: async () => true };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
    URL,
  });
  return { ...exports, calls, auditEvents };
}

function request(id, status) {
  return {
    url: "https://batchlogg.test/api/admin/feedback/update",
    formData: async () => new Map([
      ["id", id],
      ["status", status],
    ]),
  };
}

test("administrators can approve refund requests", async () => {
  const api = setup([
    { data: { id: "refund-1", category: "refund_request", status: "pending" }, error: null },
    { data: { id: "refund-1" }, error: null },
  ]);
  const response = await api.POST(request("refund-1", "approved"));

  assert.equal(response.status, 303);
  assert.equal(api.calls.find((call) => call.method === "update").args[0].status, "approved");
  assert.equal(api.auditEvents[0].details.status, "approved");
  assert.ok(api.calls.some((call) => call.method === "eq" && call.args[0] === "status" && call.args[1] === "pending"));
});

test("refund requests reject statuses outside the workflow", async () => {
  const api = setup([
    { data: { id: "refund-1", category: "refund_request" }, error: null },
  ]);
  const response = await api.POST(request("refund-1", "refunded"));

  assert.equal(response.status, 400);
  assert.equal(api.calls.some((call) => call.method === "update"), false);
});

test("existing non-refund feedback status updates remain supported", async () => {
  const api = setup([
    { data: { id: "feedback-1", category: "feedback" }, error: null },
    { data: { id: "feedback-1" }, error: null },
  ]);
  const response = await api.POST(request("feedback-1", "reviewed"));

  assert.equal(response.status, 303);
  assert.equal(api.calls.find((call) => call.method === "update").args[0].status, "reviewed");
});

test("administrators cannot override a Stripe-controlled refund status", async () => {
  const api = setup([{ data: { id: "refund-1", category: "refund_request", status: "processing" }, error: null }]);
  const response = await api.POST(request("refund-1", "denied"));
  assert.equal(response.status, 303);
  assert.equal(api.calls.some((call) => call.method === "update"), false);
});
