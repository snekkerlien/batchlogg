import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const ts = createRequire(import.meta.url)("typescript");
const code = ts.transpileModule(readFileSync(new URL("./textBlocks.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { textBlocks, numberedSteps } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
const steps = (...texts) => ({ kind: "numbers", items: texts.map((text, index) => ({ number: index + 1, text })) });

test("a numbered list is found on separate lines, also with empty lines between", () => {
  assert.deepEqual(textBlocks("1. Mash\n2) Boil\n\n3. Chill"), [steps("Mash", "Boil", "Chill")]);
});

test("a numbered list is found inside one line", () => {
  assert.deepEqual(textBlocks("1. Mash at 65.5 °C, 2. boil for 60 min, 3. chill."), [steps("Mash at 65.5 °C", "boil for 60 min", "chill.")]);
  assert.deepEqual(textBlocks("Do this: 1. Mash 2. Boil"), [{ kind: "heading", text: "Do this:" }, steps("Mash", "Boil")]);
  assert.deepEqual(textBlocks("1. Mash. 2. Boil. 3. Chill"), [steps("Mash.", "Boil.", "Chill")]);
});

test("numbers that are not a list stay in the text", () => {
  for (const text of ["Mash at 1.5 L per kg. OG 1.050, FG 1.010.", "Tapped 1. mai og drukket opp 2. juni", "Add 2. addition later, then 5. more"]) {
    assert.deepEqual(textBlocks(text), [{ kind: "text", text }], text);
  }
  assert.deepEqual(textBlocks("1. Tilsett humle før 2. tilsetning\n2. Kok"), [steps("Tilsett humle før 2. tilsetning", "Kok")]);
});

test("more about a step stays with it, and text after the list does not", () => {
  assert.deepEqual(textBlocks("1. Mash\nHold for 60 min\n- stir\n2. Boil\nGood luck!"), [
    steps("Mash\nHold for 60 min\n• stir", "Boil"), { kind: "text", text: "Good luck!" },
  ]);
});

test("bullets, headings and paragraphs are kept apart, and nothing is lost", () => {
  assert.deepEqual(textBlocks("Water:\r\n- Gypsum\r\n• Salt\r\n\r\nTaste it.\r\nThen wait."), [
    { kind: "heading", text: "Water:" }, { kind: "bullets", items: ["Gypsum", "Salt"] }, { kind: "text", text: "Taste it.\nThen wait." },
  ]);
  assert.deepEqual(textBlocks(""), []);
  assert.deepEqual(textBlocks("4. Rest\n5. Boil"), [{ kind: "numbers", items: [{ number: 4, text: "Rest" }, { number: 5, text: "Boil" }] }]);
  assert.deepEqual(textBlocks("2. juni ble det tappet"), [{ kind: "text", text: "2. juni ble det tappet" }]);
});

test("steps are numbered once", () => {
  assert.equal(numberedSteps(["Mash", " ", "2. Boil", null]), "1. Mash\n2. Boil");
  assert.equal(numberedSteps(null), "");
});
