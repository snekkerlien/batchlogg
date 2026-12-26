import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const checks = [];
const exports = {};
const next = () => ({ passed: true, cookies: { getAll: () => [], set() {} } });
new Function("exports", "require", "process", ts.transpileModule(readFileSync(new URL("../middleware.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(exports, (path) => ({
  "@supabase/ssr": { createServerClient: () => ({ auth: { getUser: async () => { checks.push("user"); return { data: { user: null } }; } } }) },
  "@supabase/supabase-js": {},
  "next/server": { NextResponse: { next } },
  "@/lib/auth/permissions": {},
})[path], { env: {} });

const request = (pathname, cookies = [], method = "GET") => ({
  method, nextUrl: { pathname }, cookies: { getAll: () => cookies.map((name) => ({ name, value: "x" })) },
});

test("files skip the middleware, and pages and APIs do not", () => {
  const [matcher] = exports.config.matcher;
  const runs = (path) => new RegExp(`^${matcher}$`).test(path);
  for (const path of ["/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/background1.png"]) assert.equal(runs(path), false, path);
  for (const path of ["/", "/dashboard", "/api/community/messages", "/members/anna.b", "/kar/1/x.y", "/banned"]) assert.equal(runs(path), true, path);
});

test("only requests with a sign-in cookie are checked", async () => {
  assert.equal((await exports.middleware(request("/api/connect/session", ["theme"]))).passed, true);
  assert.deepEqual(checks, []);
  await exports.middleware(request("/api/community/messages", ["sb-abc-auth-token.0"], "POST"));
  await exports.middleware(request("/dashboard", ["theme", "sb-abc-auth-token"]));
  assert.deepEqual(checks, ["user", "user"]);
});
