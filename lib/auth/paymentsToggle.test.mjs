import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import * as permissions from "./permissions.ts";
import * as toggles from "../features/toggles.ts";

const ts = createRequire(import.meta.url)("typescript");
const plan = {};
runInNewContext(ts.transpileModule(readFileSync(new URL("./plan.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, {
  exports: plan,
  console: { error() {}, warn() {} },
  require: (name) => ({
    "@/lib/auth/permissions": permissions,
    "@/lib/features/toggles": toggles,
    "next/server": { NextResponse: { json: (body, init) => ({ body, ...init }) } },
  })[name],
});

function database(profile, toggle) {
  return {
    from: (table) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (table === "profiles" ? { data: profile, error: null } : toggle) }) }),
    }),
  };
}
const free = { account_tier: "free", membership_status: "member" };
const on = { data: { enabled: true }, error: null };

test("while payments are off, a free member can use everything in Pro", async () => {
  const client = database(free, { data: { enabled: false }, error: null });
  assert.equal(await plan.hasPremiumAccess(client, "user"), true);
  assert.equal(await plan.hasProAccess(client, "user"), true);
  assert.equal(await plan.premiumGateResponse(client, "user"), null);
});

test("when payments are on, the plan decides", async () => {
  assert.equal(await plan.hasPremiumAccess(database(free, on), "user"), false);
  assert.equal(await plan.hasProAccess(database(free, on), "user"), false);
  assert.equal((await plan.premiumGateResponse(database(free, on), "user")).status, 403);
  assert.equal(await plan.hasPremiumAccess(database({ ...free, account_tier: "premium" }, on), "user"), true);
  assert.equal(await plan.hasProAccess(database({ ...free, account_tier: "premium" }, on), "user"), false);
  assert.equal(await plan.hasProAccess(database({ ...free, account_tier: "pro" }, on), "user"), true);
});

test("nobody is locked out when the switch is missing or can't be read", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const toggle of [{ data: null, error: null }, { data: null, error: { message: "down" } }]) {
      assert.equal(await plan.hasProAccess(database(free, toggle), "user"), true);
    }
  } finally {
    console.warn = warn;
  }
});
