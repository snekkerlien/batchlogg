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

function setup(user) {
  const calls = [];
  const serviceRole = {
    from(table) {
      const query = {};
      for (const method of ["select", "update", "eq", "is", "order", "limit", "in"]) {
        query[method] = (...args) => { calls.push({ table, method, args }); return query; };
      }
      query.then = (resolve, reject) => Promise.resolve({ data: [], count: 0, error: null }).then(resolve, reject);
      return query;
    },
  };
  const exports = {};
  runInNewContext(compiled, {
    exports, console, Date,
    require(name) {
      if (name === "next/server") return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      if (name === "@/lib/supabase/supabaseServerFinal") return {
        supabaseServer: () => ({ supabase: { auth: { getUser: async () => ({ data: { user }, error: null }) } }, serviceRole }),
      };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { ...exports, calls };
}

test("notification reads and updates are scoped to the signed-in recipient", async () => {
  const api = setup({ id: "member-1" });
  assert.equal((await api.GET()).status, 200);
  assert.equal((await api.PATCH({ json: async () => ({ ids: ["11111111-1111-1111-1111-111111111111"] }) })).status, 200);
  assert.equal((await api.DELETE()).status, 200);
  assert.equal(api.calls.filter((call) => call.method === "eq" && call.args[0] === "recipient_id" && call.args[1] === "member-1").length, 4);
  assert.ok(api.calls.some((call) => call.method === "in" && call.args[0] === "id"));
});

test("anonymous users and invalid notification ids cannot change notifications", async () => {
  const anonymous = setup(null);
  assert.equal((await anonymous.DELETE()).status, 401);
  assert.equal(anonymous.calls.length, 0);
  const api = setup({ id: "member-1" });
  assert.equal((await api.PATCH({ json: async () => ({ ids: ["invalid"] }) })).status, 400);
  assert.equal(api.calls.length, 0);
});
