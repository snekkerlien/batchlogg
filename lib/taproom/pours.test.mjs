import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as containers from "./containers.ts";
import { daysOnTap, summarizeKegs } from "./history.ts";
import * as pours from "./pours.ts";

const ts = createRequire(import.meta.url)("typescript");
const USER = "user-1";
const KEG = "11111111-1111-4111-8111-111111111111";
const POUR = "22222222-2222-4222-8222-222222222222";
const TOKEN = "a".repeat(43);

class NextResponse {
  static json(body, init = {}) {
    return { status: init.status ?? 200, body: JSON.parse(JSON.stringify(body)) };
  }
}

function loadRoute(path, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports, URL, Date, JSON, Map, Set, Promise, console: { error() {} },
    require(name) {
      if (name === "next/server") return { NextResponse };
      if (name === "@/lib/connect/readings") return { isUuid: (value) => /^[0-9a-f-]{36}$/.test(value) };
      if (name === "@/lib/taproom/pours") return pours;
      if (name === "node:crypto") return { randomBytes: () => ({ toString: () => TOKEN }) };
      if (name in modules) return modules[name];
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return exports;
}

function rpcClient(result) {
  const calls = [];
  return { calls, rpc: async (name, args) => { calls.push({ name, args }); return result; } };
}

const request = (body) => ({ url: "http://localhost/x", json: async () => body });

test("glass sizes are limited and rounded to centilitres", () => {
  assert.equal(pours.parseGlassSize(0.4), 0.4);
  assert.equal(pours.parseGlassSize(0.333), 0.33);
  for (const value of [0, 0.01, 2.5, -1, NaN, "0.4", null, undefined]) {
    assert.equal(pours.parseGlassSize(value), null);
  }
  for (const size of pours.GLASS_SIZES_L) assert.equal(pours.parseGlassSize(size), size);
});

test("the owner pours only from their own kegs and sees why a pour failed", async () => {
  for (const [result, status] of [
    [{ data: { status: "ok", pour_id: POUR, remaining: "18.1" }, error: null }, 201],
    [{ data: { status: "empty" }, error: null }, 409],
    [{ data: { status: "not_found" }, error: null }, 404],
    [{ data: null, error: { message: "down" } }, 500],
  ]) {
    const serviceRole = rpcClient(result);
    const { POST } = loadRoute("../../app/api/taproom/[id]/pour/route.ts", {
      "@/lib/taproom/server": { authorizeTaproomRequest: async () => ({ user: { id: USER }, serviceRole }) },
    });
    const response = await POST(request({ amount: 0.4 }), { params: { id: KEG } });
    assert.equal(response.status, status);
    assert.deepEqual(serviceRole.calls[0].args, {
      p_user_id: USER, p_container_id: KEG, p_amount: 0.4, p_guest: false,
    });
    if (status === 201) assert.equal(response.body.remaining, 18.1);
    assert.equal((await POST(request({ amount: 9 }), { params: { id: KEG } })).status, 400);
    assert.equal(serviceRole.calls.length, 1);
  }
});

function guestRoute(owner, result) {
  const serviceRole = rpcClient(result);
  const route = loadRoute("../../app/api/taplist/[token]/pour/route.ts", {
    "@/lib/supabase/supabaseServerFinal": { supabaseServer: () => ({ serviceRole }) },
    "@/lib/taproom/tapList": { findTapListOwner: async (_client, token) => (token === TOKEN ? owner : null) },
  });
  return { serviceRole, route };
}

test("guests choose from fixed glass sizes, and only when the owner allows it", async () => {
  const ok = { data: { status: "ok", pour_id: POUR, remaining: 3 }, error: null };
  const owner = { userId: USER, guestsCanPour: true, glassSize: 0.45 };
  const allowed = guestRoute(owner, ok);
  const response = await allowed.route.POST(request({ beer: KEG, amount: 0.33 }), { params: { token: TOKEN } });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, { pourId: POUR });
  assert.deepEqual(allowed.serviceRole.calls[0].args, {
    p_user_id: USER, p_container_id: KEG, p_amount: 0.33, p_guest: true,
  });
  assert.equal((await allowed.route.POST(request({ beer: KEG, amount: 0.45 }), { params: { token: TOKEN } })).status, 201);
  for (const amount of [undefined, 0.34, 2, -0.4, "0.4"]) {
    assert.equal((await allowed.route.POST(request({ beer: KEG, amount }), { params: { token: TOKEN } })).status, 400);
  }
  assert.equal(allowed.serviceRole.calls.length, 2);
  assert.equal((await allowed.route.POST(request({ beer: KEG, amount: 0.4 }), { params: { token: "wrong" } })).status, 404);
  assert.equal((await allowed.route.POST(request({}), { params: { token: TOKEN } })).status, 400);

  const closed = guestRoute({ ...owner, guestsCanPour: false }, ok);
  assert.equal((await closed.route.POST(request({ beer: KEG, amount: 0.4 }), { params: { token: TOKEN } })).status, 404);
  assert.equal(
    (await closed.route.DELETE({ url: `http://localhost/x?pour=${POUR}` }, { params: { token: TOKEN } })).status, 404
  );
  assert.equal(closed.serviceRole.calls.length, 0);

  const limited = guestRoute(owner, { data: { status: "limit" }, error: null });
  assert.equal((await limited.route.POST(request({ beer: KEG, amount: 0.4 }), { params: { token: TOKEN } })).status, 429);
});

test("guests undo with the guest rules", async () => {
  const { route, serviceRole } = guestRoute(
    { userId: USER, guestsCanPour: true, glassSize: 0.4 },
    { data: { status: "ok", container_id: KEG, remaining: 3 }, error: null }
  );
  const response = await route.DELETE({ url: `http://localhost/x?pour=${POUR}` }, { params: { token: TOKEN } });
  assert.deepEqual(response.body, { ok: true });
  assert.deepEqual(serviceRole.calls[0].args, { p_user_id: USER, p_pour_id: POUR, p_guest: true });
});

test("the tap list link is made once and only replaced when asked", async () => {
  for (const [existing, body, expected] of [
    [null, { tap_list_enabled: true }, TOKEN],
    ["old", { tap_list_enabled: true }, undefined],
    ["old", { new_link: true }, TOKEN],
    ["old", { tap_list_enabled: false }, undefined],
  ]) {
    let saved;
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: { tap_list_token: existing }, error: null }),
      upsert(values) { saved = values; return query; },
      single: async () => ({ data: saved, error: null }),
    };
    const { PATCH } = loadRoute("../../app/api/taproom/settings/route.ts", {
      "@/lib/taproom/server": {
        authorizeTaproomRequest: async () => ({ user: { id: USER }, serviceRole: { from: () => query } }),
        SETTINGS_COLUMNS: "", toTaproomSettings: (row) => row,
      },
    });
    assert.equal((await PATCH(request(body))).status, 200);
    assert.equal(saved.tap_list_token, expected);
    assert.equal(saved.user_id, USER);
    for (const invalid of [null, [], {}, { guests_can_pour: "yes" }, { glass_size_l: 5 }, { tap_list_name: "x".repeat(61) }]) {
      assert.equal((await PATCH(request(invalid))).status, 400);
    }
  }
});

test("keg history shows days on tap, the average and the fastest keg", () => {
  const keg = (beer_name, tapped_at, emptied_at, volume_l = 19) => ({ beer_name, tapped_at, emptied_at, volume_l });
  assert.equal(daysOnTap(keg("A", "2026-12-01", "2026-12-11T20:00:00+00:00")), 10);
  assert.equal(daysOnTap(keg("A", "2026-12-01", "2026-12-01T20:00:00+00:00")), 1);
  assert.equal(daysOnTap(keg("A", null, "2026-12-01T20:00:00+00:00")), null);
  assert.equal(daysOnTap(keg("A", "2026-12-05", "2026-12-01T20:00:00+00:00")), null);

  const slow = keg("Slow", "2026-11-01", "2026-12-01T10:00:00+00:00");
  const small = keg("Small", "2026-12-01", "2026-12-09T10:00:00+00:00", 5);
  const fast = keg("Fast", "2026-12-01", "2026-12-11T10:00:00+00:00");
  const summary = summarizeKegs([slow, small, fast, keg("Unknown", null, "2026-12-01T10:00:00+00:00")]);
  assert.equal(summary.averageDays, 16);
  assert.equal(summary.fastest.beer_name, "Fast");
  assert.equal(summarizeKegs([fast]).fastest, null);
  assert.equal(summarizeKegs([]).averageDays, null);
});

test("a shared tap list shows only beers on tap, and nothing when sharing is off", async () => {
  const filters = [];
  let settings = { user_id: USER, tap_list_name: null, guests_can_pour: false, glass_size_l: "0.40" };
  const rows = {
    taproom_containers: [{
      id: KEG, name: "Keg 1", capacity: "19.00", remaining: "2.00", batch_id: "batch-1",
      beer_name: null, abv: null, tap_number: 1, tare_weight_kg: "4.1",
    }],
    batches: [{ id: "batch-1", name: "Pale Ale", abv: 5.44, ebc: 12, beer_style: "Pale Ale" }],
    profiles: { preferred_language: "nb" },
    batch_label_designs: [],
  };
  const serviceRole = {
    from(table) {
      const query = {
        select: () => query, order: () => query, in: () => query,
        eq(column, value) { filters.push([table, column, value]); return query; },
        maybeSingle: async () => ({ data: table === "taproom_settings" ? settings : rows[table], error: null }),
        then: (resolve) => resolve({ data: rows[table], error: null }),
      };
      return query;
    },
  };
  let available = true;
  const { loadTapList } = loadRoute("./tapList.ts", {
    "@/lib/i18n/language": { isAvailableSiteLanguage: (value) => value === "nb" },
    "@/lib/labels/labelDesigns": { LABEL_DESIGN_BUCKET: "labels" },
    "@/lib/taproom/containers": containers,
    "@/lib/taproom/server": { isTaproomAvailableTo: async () => available },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(await loadTapList(serviceRole, TOKEN))), {
    name: null, language: "nb", guestsCanPour: false, glassSize: 0.4,
    beers: [{
      id: KEG, tap: 1, name: "Pale Ale", style: "Pale Ale", abv: 5.4, ebc: 12,
      percent: 11, low: true, glasses: 5, labelUrl: null,
    }],
  });
  for (const expected of [
    ["taproom_settings", "tap_list_enabled", true],
    ["taproom_containers", "user_id", USER],
    ["taproom_containers", "status", "on_tap"],
    ["batches", "user_id", USER],
  ]) assert.ok(filters.some((filter) => JSON.stringify(filter) === JSON.stringify(expected)), String(expected));

  assert.equal(await loadTapList(serviceRole, "short"), null);
  available = false;
  assert.equal(await loadTapList(serviceRole, TOKEN), null);
  available = true;
  settings = null;
  assert.equal(await loadTapList(serviceRole, TOKEN), null);
});
