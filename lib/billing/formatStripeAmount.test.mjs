import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = readFileSync(new URL("./formatStripeAmount.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports, Intl });

test("formats Stripe amounts using currency-specific minor units", () => {
  assert.equal(exports.formatStripeAmount(499, "usd", "en-US"), "$4.99");
  assert.equal(exports.formatStripeAmount(500, "jpy", "en-US"), "¥500");
  assert.equal(exports.formatStripeAmount(50000, "isk", "en-US"), "ISK 500");
  assert.equal(exports.formatStripeAmount(50000, "ugx", "en-US"), "UGX 500");
});
