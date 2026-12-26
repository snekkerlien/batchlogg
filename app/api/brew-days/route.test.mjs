import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as invitations from "../../../lib/brewDayInvitations.ts";
import * as brewDays from "../../../lib/brewDays.ts";

const ts = createRequire(import.meta.url)("typescript");
const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const id = (number) => `11111111-1111-4111-8111-${String(number).padStart(12, "0")}`;
const HOST = id(0);
const friends = (count) => Array.from({ length: count }, (_, index) => id(index + 1));

async function create({ premium, open = 0, invited = 0, openError = null, volume }) {
  const inserted = [];
  const serviceRole = {
    from(table) {
      let counting = false;
      const query = {
        select(_columns, options) { counting = options?.head === true; return query; },
        eq() { return query; },
        or() { return query; },
        maybeSingle() { return query; },
        single() { return query; },
        insert(rows) { inserted.push([table, rows]); return query; },
        then(resolve, reject) {
          const data = {
            recipes: { id: id(99), name: "Pale ale" },
            community_friendships: friends(20).map((friend) => ({ user_a: HOST, user_b: friend })),
            brew_day_events: { id: id(98) },
          }[table] ?? null;
          return Promise.resolve(
            counting ? { count: openError ? null : open, error: openError } : { data, error: null }
          ).then(resolve, reject);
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
    "@/lib/recipes/scaleRecipe": {
      parseBatchVolume: (value) => (Number(value) > 0 ? Number(value) : null),
      scaleRecipe: (recipe, liters) => ({ ...recipe, volume: liters }),
    },
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({
        serviceRole,
        supabase: { auth: { getUser: async () => ({ data: { user: { id: HOST } }, error: null }) } },
      }),
    },
  };
  const exports = {};
  runInNewContext(source, { exports, console: { error() {} }, require: (name) => modules[name] });
  const response = await exports.POST(new Request("https://example.com", {
    method: "POST",
    body: JSON.stringify({
      recipeId: id(99),
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      inviteeIds: friends(invited),
      volume,
    }),
  }));
  const event = inserted.find(([table]) => table === "brew_day_events")?.[1];
  if (volume !== undefined) return { status: response.status, volume: event?.recipe_snapshot.volume };
  return { status: response.status, created: Boolean(event) };
}

test("the free plan includes one open Brew Day with up to 3 friends", async () => {
  assert.deepEqual(await create({ premium: false, invited: 3 }), { status: 201, created: true });
  assert.deepEqual(await create({ premium: false, invited: 4 }), { status: 403, created: false });
  assert.deepEqual(await create({ premium: false, open: 1 }), { status: 403, created: false });
  assert.deepEqual(await create({ premium: false, openError: { message: "down" } }), { status: 500, created: false });
});

test("Premium can host several Brew Days with up to 20 friends", async () => {
  assert.deepEqual(await create({ premium: true, open: 5, invited: 20 }), { status: 201, created: true });
});

test("the recipe follows the chosen volume", async () => {
  assert.deepEqual(await create({ premium: true, volume: 12 }), { status: 201, volume: 12 });
  assert.deepEqual(await create({ premium: true, volume: -1 }), { status: 400, volume: undefined });
});

test("a Brew Day is open until it has ended", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  assert.equal(brewDays.isBrewDayOpen(null, now), true);
  assert.equal(brewDays.isBrewDayOpen("2026-12-25T13:00:00Z", now), true);
  assert.equal(brewDays.isBrewDayOpen("2026-12-25T11:00:00Z", now), false);
});
