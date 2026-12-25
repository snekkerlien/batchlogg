import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const code = ts.transpileModule(readFileSync(new URL("./ingredientTotals.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { ingredientTotals } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

test("malts and hops are added up, dry hops included", () => {
  assert.deepEqual(ingredientTotals({
    malts: [{ name: "Pale", amount: "4.1" }, { name: "Black", amount: 0.2 }],
    hops: [{ name: "Citra", amount: "10" }, { name: "Magnum", amount: "7,5" }, { name: "citra ", amount: 20 }],
    dry_hops: [{ name: "Citra", amount: 50 }],
  }), { malt: 4.3, hops: 87.5, hopsByName: [{ name: "Citra", amount: 80 }] });
});

test("a total is left out when it would repeat what is already there", () => {
  assert.deepEqual(ingredientTotals({ malts: [{ name: "Pale", amount: 4 }], hops: [{ name: "Citra", amount: 5 }] }), { malt: null, hops: null, hopsByName: [] });
  assert.deepEqual(ingredientTotals({ hops: [{ name: "Citra", amount: 5 }, { name: "Citra", amount: 5 }] }), { malt: null, hops: 10, hopsByName: [] });
  assert.deepEqual(ingredientTotals({ malts: null, hops: [{ name: "x", amount: "?" }, null] }), { malt: null, hops: null, hopsByName: [] });
});
