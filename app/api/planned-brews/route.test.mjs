import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const source = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const id = (number) => `11111111-1111-4111-8111-${String(number).padStart(12, "0")}`;
const [USER, RECIPE, VESSEL, PLAN] = [0, 1, 2, 3].map(id);

async function call(method, body, { premium = false, planned = 0, owned = [RECIPE, VESSEL, PLAN], user = USER } = {}) {
  const writes = [];
  const serviceRole = {
    from(table) {
      const filters = {};
      let counting = false;
      const query = {
        select(_columns, options) { counting = options?.head === true; return query; },
        eq(column, value) { filters[column] = value; return query; },
        maybeSingle() { return query; },
        single() { return query; },
        insert(row) { writes.push(["insert", row]); filters.id = PLAN; return query; },
        update(row) { writes.push(["update", row, filters]); return query; },
        delete() { writes.push(["delete", filters]); return query; },
        then(resolve, reject) {
          const found = filters.id && owned.includes(filters.id) ? { id: filters.id } : null;
          return Promise.resolve(counting ? { count: planned, error: null } : { data: found, error: null }).then(resolve, reject);
        },
      };
      assert.ok(["recipes", "kar", "planned_brews"].includes(table));
      return query;
    },
  };
  const modules = {
    "next/server": { NextResponse: { json: (data, options) => Response.json(data, options) } },
    "@/lib/auth/plan": { hasPremiumAccess: async () => premium },
    "@/lib/brewing/plannedBrews": {
      FREE_MAX_PLANNED_BREWS: 1,
      MAX_PLANNED_VOLUME_L: 100_000,
      isCalendarDate: (value) => /^\d{4}-\d{2}-\d{2}$/.test(value),
    },
    "@/lib/supabase/supabaseServerFinal": {
      supabaseServer: () => ({
        serviceRole,
        supabase: { auth: { getUser: async () => ({ data: { user: user && { id: user } }, error: null }) } },
      }),
    },
  };
  const exports = {};
  runInNewContext(source, { exports, console: { error() {} }, require: (name) => modules[name] });
  const url = new URL("https://example.com/api/planned-brews");
  if (method === "DELETE") url.searchParams.set("id", body);
  const request = new Request(url, { method, ...(method === "DELETE" ? {} : { body: JSON.stringify(body) }) });
  Object.defineProperty(request, "nextUrl", { value: url });
  return { status: (await exports[method](request)).status, writes };
}

const plan = { recipeId: RECIPE, date: "2027-01-03", volume: 20, vesselId: null };

test("the free plan includes one planned brew, and Premium has more", async () => {
  assert.equal((await call("POST", plan)).status, 201);
  const second = await call("POST", plan, { planned: 1 });
  assert.deepEqual([second.status, second.writes.length], [403, 0]);
  assert.equal((await call("POST", plan, { planned: 5, premium: true })).status, 201);
  assert.equal((await call("POST", plan, { planned: 100, premium: true })).status, 400);
});

test("only your own recipes and vessels can be planned", async () => {
  assert.equal((await call("POST", plan, { user: null })).status, 401);
  assert.equal((await call("POST", plan, { owned: [] })).status, 404);
  assert.equal((await call("POST", { ...plan, vesselId: VESSEL }, { owned: [RECIPE] })).status, 404);
  const saved = await call("POST", { ...plan, vesselId: VESSEL });
  assert.equal(saved.writes[0][1].user_id, USER);
  assert.equal(saved.writes[0][1].kar_id, VESSEL);
});

test("a brew needs a date and a volume", async () => {
  for (const wrong of [{ date: "soon" }, { volume: 0 }, { volume: "20" }, { volume: 1e9 }, { recipeId: "x" }, { vesselId: "x" }]) {
    const result = await call("POST", { ...plan, ...wrong });
    assert.deepEqual([result.status, result.writes.length], [400, 0], JSON.stringify(wrong));
  }
});

test("a planned brew is changed and deleted by its owner only", async () => {
  const changed = await call("PATCH", { ...plan, id: PLAN, volume: 25 });
  assert.equal(changed.status, 200);
  assert.equal(changed.writes[0][1].volume_l, 25);
  assert.equal(changed.writes[0][2].user_id, USER);
  assert.equal((await call("PATCH", { ...plan, id: PLAN }, { owned: [] })).status, 404);
  const deleted = await call("DELETE", PLAN);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.writes[0][1].user_id, USER);
  assert.equal((await call("DELETE", "x")).status, 404);
});
