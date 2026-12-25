import assert from "node:assert/strict";
import { test } from "node:test";
import { inParts, loadAllRows } from "./loadAllRows.ts";

function table(count) {
  const rows = Array.from({ length: count }, (_, id) => ({ id }));
  const requests = [];
  return {
    rows,
    requests,
    load: async (from, to) => {
      requests.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    },
  };
}

test("lists longer than one part are read in full and in order", async () => {
  for (const count of [0, 1, 999, 1000, 1001, 2500]) {
    const source = table(count);
    assert.deepEqual(await loadAllRows(source.load), source.rows, String(count));
  }
  const source = table(2500);
  await loadAllRows(source.load);
  assert.deepEqual(source.requests, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test("a failed part fails the whole list instead of showing it cut off", async () => {
  const failure = new Error("offline");
  await assert.rejects(
    loadAllRows(async (from) => from === 0
      ? { data: Array.from({ length: 1000 }, (_, id) => ({ id })), error: null }
      : { data: null, error: failure }),
    failure
  );
});

test("IDs are split without losing any", () => {
  const ids = Array.from({ length: 205 }, (_, id) => id);
  assert.deepEqual(inParts(ids).map((part) => part.length), [100, 100, 5]);
  assert.deepEqual(inParts(ids).flat(), ids);
  assert.deepEqual(inParts([]), []);
});
