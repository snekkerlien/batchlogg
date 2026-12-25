import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const code = ts.transpileModule(readFileSync(new URL("./stockMath.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { readStock } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

test("the stock can be written as a sum or as a change", () => {
  const cases = [
    ["25", 25, false], ["10+15", 25, true], ["10 + 15 - 5", 20, true], ["+15", 25, true], ["-4", 6, true],
    ["− 4", 6, true], ["+1,5", 11.5, true], ["0.1+0.2", 0.3, true], ["-15", -5, true], [".5", 0.5, false], ["0", 0, false],
  ];
  for (const [written, amount, isSum] of cases) assert.deepEqual(readStock(written, 10), { amount, isSum }, written);
});

test("anything else is not guessed", () => {
  for (const written of ["", "+", "10+", "10++5", "1 0", "10*2", "ten", "1e5", "5 g"]) assert.equal(readStock(written, 10), null, written);
});
