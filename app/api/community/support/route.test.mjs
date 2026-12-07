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
const conversationId = "11111111-1111-1111-1111-111111111111";

function setup(role, results) {
  const calls = [];
  const serviceRole = {
    from(table) {
      const query = {};
      for (const method of ["select", "eq", "neq", "is", "in", "or", "order", "limit", "lt", "update", "insert", "upsert"]) {
        query[method] = (...args) => {
          calls.push({ table, method, args });
          return query;
        };
      }
      const result = () => {
        const next = results[table]?.shift();
        assert.ok(next, `Unexpected query on ${table}`);
        return Promise.resolve(next);
      };
      query.maybeSingle = result;
      query.single = result;
      query.then = (resolve, reject) => result().then(resolve, reject);
      return query;
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "next/server") return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      if (name === "@/lib/supabase/supabaseServerFinal") {
        return {
          supabaseServer: () => ({
            supabase: { auth: { getUser: async () => ({ data: { user: { id: "viewer" } } }) } },
            serviceRole,
          }),
        };
      }
      if (name === "@/lib/auth/permissions") {
        return {
          normalizeMembershipRole: (value) => value,
          hasPermission: (value) => value === "admin",
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
    Date,
  });
  results.profiles = [{ data: { membership_status: role }, error: null }];
  return { ...exports, calls };
}

function request(body) {
  return { json: async () => body };
}

test("only administrators can close or reopen support tickets", async () => {
  const api = setup("member", {});
  const response = await api.PATCH(request({ conversationId, closed: true }));
  assert.equal(response.status, 403);
  assert.equal(api.calls.some((call) => call.table === "feedback_conversations"), false);
});

test("administrators can close and reopen tickets", async () => {
  for (const closed of [true, false]) {
    const api = setup("admin", {
      feedback_conversations: [
        { data: { id: conversationId, user_id: "submitter" }, error: null },
        { data: { closed_at: closed ? "2026-12-07T00:00:00Z" : null }, error: null },
      ],
      community_blocks: [{ data: [], error: null }],
    });
    const response = await api.PATCH(request({ conversationId, closed }));
    assert.equal(response.status, 200);
    const update = api.calls.find((call) => call.method === "update");
    assert.equal(update.args[0].closed_at === null, !closed);
    assert.equal((await response.json()).closedAt === null, !closed);
  }
});

test("closed tickets reject messages, including a concurrent close", async () => {
  for (const closedAt of ["2026-12-07T00:00:00Z", null]) {
    const api = setup("member", {
      feedback_conversations: [{ data: { id: conversationId, user_id: "viewer", closed_at: closedAt }, error: null }],
      community_blocks: [{ data: [], error: null }],
      feedback_messages: [{ data: null, error: { code: "P0001", message: "Support conversation is closed" } }],
    });
    const response = await api.POST(request({ conversationId, message: "Hello" }));
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "This ticket is closed.");
    assert.equal(api.calls.some((call) => call.method === "insert"), !closedAt);
  }
});

test("closed conversations remain in the inbox even without messages", async () => {
  const api = setup("member", {
    feedback_conversations: [{ data: [
      { id: conversationId, feedback_id: "feedback", user_id: "viewer", created_at: "2026-12-07", closed_at: "2026-12-07" },
      { id: "another", feedback_id: "other", user_id: "viewer", created_at: "2026-12-07", closed_at: null },
    ], error: null }],
    feedback: [{ data: [
      { id: "feedback", category: "bug", message: "Closed", username: "member" },
      { id: "other", category: "bug", message: "Open", username: "member" },
    ], error: null }],
    feedback_messages: [{ data: [], error: null }],
  });
  const response = await api.GET({ nextUrl: new URL("http://localhost/api/community/support") });
  const { conversations } = await response.json();
  assert.equal(conversations.length, 1);
  assert.equal(conversations[0].id, conversationId);
  assert.equal(conversations[0].latest, null);
  assert.ok(conversations[0].closedAt);
});
