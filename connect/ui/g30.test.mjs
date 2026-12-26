import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeG30, fileStamp, G30_NOTES } from "./g30.js";
import { STRINGS } from "./strings.js";

test("the file name has the local date and time", () => {
  assert.equal(fileStamp(new Date(2026, 0, 2, 3, 4, 5)), "2026-01-02 03-04-05");
});

test("reads the messages it knows and ignores the rest", () => {
  assert.deepEqual(decodeG30('0003cdd1  58  "X61.0,22.8"'), { target: 61, temperature: 22.8 });
  assert.deepEqual(decodeG30('0003cdd1  59  "Y1,0,0,0,0,0,1,0"'), { heating: true, pump: false });
  assert.deepEqual(decodeG30('0003cdd1  54  "T1,30,60,12,ZZZZZZZZ"'), { timer: { left: 30, total: 60 } });
  assert.deepEqual(decodeG30('0003cdd1  54  "T0,0,0,0,ZZZZZZZZ"'), { timer: null });
  assert.deepEqual(decodeG30('0003cdd1  57  "W75,0,0,0,0,0"'), { power: 75 });
  assert.deepEqual(decodeG30('0003cdd1  56  "V0,1"'), { fahrenheit: false });
  for (const other of ["0003cdd1  01 c8", '0003cdd1  58  "X61.0"', '0003cdd1  58  "X,"', '0003cdd1  46  "F1.2"']) {
    assert.deepEqual(decodeG30(other), {});
  }
});

test("every note has a text", () => {
  for (const key of G30_NOTES) assert.ok(STRINGS.en[key] && STRINGS.nb[key], key);
});
