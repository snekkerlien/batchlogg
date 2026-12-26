import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as invitations from "../../../../../lib/brewDayInvitations.ts";
import * as brewDays from "../../../../../lib/brewDays.ts";

const ts = createRequire(import.meta.url)("typescript");
const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const id = (number) => `11111111-1111-4111-8111-${String(number).padStart(12, "0")}`;
const HOST = id(0);
const EVENT = id(500);

async function run(method, { user = HOST, premium = true, friends = 25, crew = {}, invite = [], notifyError = null }) {
  const saved = [];
  const serviceRole = {
    from(table) {
      const filters = {};
      let result;
      const query = {
        select() { return query; },
        eq(column, value) { filters[column] = value; return query; },
        in(_column, ids) { filters.ids = ids; return query; },
        or() { return query; },
        order() { return query; },
        maybeSingle() { return query; },
        upsert(rows, options) { saved.push([table, rows.map((row) => [row.user_id, row.status]), options.onConflict]); result = { error: null }; return query; },
        insert(rows) { saved.push([table, rows.map((row) => row.recipient_id)]); result = { error: notifyError }; return query; },
        then(resolve, reject) {
          const data = {
            brew_day_events: filters.host_id === HOST ? { id: EVENT } : null,
            brew_day_participants: [[HOST, "host"], ...Object.entries(crew)].map(([user_id, status]) => ({ user_id, status })),
            community_friendships: Array.from({ length: friends }, (_, index) => ({ user_a: HOST, user_b: id(index + 1) })),
            profiles: filters.ids?.map((friend) => ({ id: friend, username: friend })),
          }[table];
          return Promise.resolve(result ?? { data, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const modules = {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/auth/plan": { hasPremiumAccess: async () => premium },
    "@/lib/brewDays": brewDays,
    "@/lib/brewDayInvitations": invitations,
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({
        serviceRole,
        supabase: { auth: { getUser: async () => ({ data: { user: user && { id: user } }, error: null }) } },
      }),
    },
  };
  const exports = {};
  runInNewContext(source, { exports, console: { error() {} }, require: (name) => modules[name] });
  const request = new Request("https://example.com", method === "POST"
    ? { method, body: JSON.stringify({ inviteeIds: invite }) }
    : {});
  const response = await exports[method](request, { params: { id: EVENT } });
  return { status: response.status, body: await response.json(), saved };
}

test("the host sees the friends who are not invited, and how many places are left", async () => {
  const { body } = await run("GET", { friends: 4, crew: { [id(1)]: "accepted", [id(2)]: "declined" }, premium: false });
  assert.deepEqual(body.friends.map((friend) => friend.id), [id(2), id(3), id(4)]);
  assert.equal(body.placesLeft, 2);
});

test("friends can be invited later, also those who said no, without disturbing the others", async () => {
  const { status, body, saved } = await run("POST", {
    crew: { [id(1)]: "accepted", [id(2)]: "declined" },
    invite: [id(1), id(2), id(3)],
  });
  assert.equal(status, 200);
  assert.deepEqual(body, { invited: 2, notificationWarning: false });
  assert.deepEqual(saved, [
    ["brew_day_participants", [[id(2), "invited"], [id(3), "invited"]], "event_id,user_id"],
    ["community_notifications", [id(2), id(3)]],
  ]);
  assert.equal((await run("POST", { invite: [id(3)], notifyError: { message: "down" } })).body.notificationWarning, true);
});

test("only the host can invite, only friends, and only as many as the plan allows", async () => {
  const refused = async (options) => {
    const { status, saved } = await run("POST", options);
    assert.deepEqual(saved, []);
    return status;
  };
  assert.equal(await refused({ user: null, invite: [id(1)] }), 401);
  assert.equal(await refused({ user: id(1), invite: [id(2)] }), 404);
  assert.equal(await refused({ invite: [] }), 400);
  assert.equal(await refused({ invite: [id(99)] }), 400);
  const crew = { [id(1)]: "accepted", [id(2)]: "invited" };
  assert.equal(await refused({ premium: false, crew, invite: [id(3), id(4)] }), 403);
  assert.equal((await run("POST", { premium: false, crew, invite: [id(3)] })).status, 200);
  const many = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [id(index + 1), "invited"]));
  assert.equal(await refused({ crew: many, invite: [id(21)] }), 400);
});
