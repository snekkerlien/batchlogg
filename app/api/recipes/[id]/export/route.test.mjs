import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const compiled = ts.transpileModule(readFileSync(new URL("./route.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
}).outputText;

function setup(user, recipe) {
  const exports = {};
  const calls = [];
  class NextResponse extends Response {
    static json(body, options) {
      return Response.json(body, options);
    }
  }
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === "next/server") return { NextResponse };
      if (name === "@/lib/auth/plan") {
        return { premiumGateResponse: async () => Response.json({ error: "Premium required" }, { status: 403 }) };
      }
      if (name === "@/lib/recipes/beerFileFormats") {
        return {
          recipeToBeerXml: (value) => `<recipe>${value.name}</recipe>`,
          recipeToBeerJson: (value) => ({ name: value.name }),
        };
      }
      if (name === "@/lib/supabase/supabaseServerFinal") {
        return {
          supabaseServer: () => ({
            supabase: { auth: { getUser: async () => ({ data: { user }, error: null }) } },
            serviceRole: {
              from(table) {
                calls.push(table);
                const filters = {};
                return {
                  select() { return this; },
                  eq(field, value) { filters[field] = value; return this; },
                  async maybeSingle() {
                    const match = recipe && Object.entries(filters).every(([field, value]) => recipe[field] === value);
                    return { data: match ? recipe : null, error: null };
                  },
                };
              },
            },
          }),
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    console,
  });
  return { ...exports, calls };
}

const recipe = { id: "recipe-1", user_id: "owner", name: "=Example", type: "Beer" };
const request = (format) => ({ nextUrl: new URL(`http://localhost/api/recipes/recipe-1/export?format=${format}`) });
const params = { params: { id: "recipe-1" } };

test("free users can export their own recipes in every supported format", async () => {
  const api = setup({ id: "owner" }, recipe);
  for (const [format, extension] of [["json", "json"], ["csv", "csv"], ["beerxml", "xml"], ["beerjson", "beerjson"]]) {
    const response = await api.GET(request(format), params);
    assert.equal(response.status, 200, format);
    assert.match(response.headers.get("content-disposition"), new RegExp(`\\.${extension}"$`));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const body = await response.text();
    assert.ok(body.includes(format === "csv" ? "'=Example" : "=Example"), format);
  }
});

test("exports remain restricted to authenticated recipe owners", async () => {
  const anonymous = setup(null, recipe);
  assert.equal((await anonymous.GET(request("json"), params)).status, 401);
  assert.equal(anonymous.calls.length, 0);
  const otherUser = setup({ id: "someone-else" }, recipe);
  assert.equal((await otherUser.GET(request("json"), params)).status, 404);
});

test("format restrictions still apply to free users", async () => {
  const api = setup({ id: "owner" }, { ...recipe, type: "Wine" });
  assert.equal((await api.GET(request("beerxml"), params)).status, 400);
  assert.equal((await api.GET(request("invalid"), params)).status, 400);
});
