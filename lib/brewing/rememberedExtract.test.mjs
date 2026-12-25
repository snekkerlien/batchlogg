import "../testing/alias.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { rememberedExtract, rememberExtracts, renameMalt } = await import("./rememberedExtract.ts");
const remembered = rememberExtracts([
  { malts: [{ name: "Viking Pilsner malt", extract: "81.5" }, { name: "Caramunich I", extract: 73 }, { name: "Crystal 60", extract: "74,5" }] },
  { malts: [{ name: "viking  pilsner malt", extract: "79" }, { name: "Munich", extract: "" }, { name: "Bad", extract: "140" }, null] },
  { malts: null },
]);

test("the latest number for a malt is remembered", () => {
  assert.equal(rememberedExtract(remembered, " Viking Pilsner Malt"), "81.5");
  assert.equal(rememberedExtract(remembered, "Crystal 60"), "74.5");
  for (const name of ["Munich", "Bad", "", "Pilsner"]) assert.equal(rememberedExtract(remembered, name), "");
});

test("typos are found, but not another malt", () => {
  assert.equal(rememberedExtract(remembered, "Vikng Pislner malt"), "81.5");
  for (const name of ["Caramunich II", "Crystal 80", "Viking Pale malt"]) assert.equal(rememberedExtract(remembered, name), "");
  const similar = rememberExtracts([{ malts: [{ name: "Carabelga", extract: 70 }, { name: "Carabelgo", extract: 75 }] }]);
  assert.equal(rememberedExtract(similar, "Carabelge"), "");
});

test("the number follows the name until the brewer types one", () => {
  const empty = { name: "", extract: "", amount: "5" };
  const filled = renameMalt(empty, "Crystal 60", remembered);
  assert.deepEqual(filled, { name: "Crystal 60", extract: "74.5", amount: "5" });
  assert.equal(renameMalt(filled, "Crystal 600", remembered).extract, "");
  assert.equal(renameMalt({ ...filled, extract: "70" }, "Caramunich I", remembered).extract, "70");
});
