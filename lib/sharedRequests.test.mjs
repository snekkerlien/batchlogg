import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { forgetSharedRequests, shareRequest } from "./sharedRequests.ts";

afterEach(forgetSharedRequests);

function counter(answer = async (count) => count) {
  let count = 0;
  return { load: () => answer(++count), count: () => count };
}

test("requests at the same time share one answer", async () => {
  const source = counter();
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => shareRequest("a", source.load))), [1, 1, 1]);
  await shareRequest("b", source.load);
  assert.equal(source.count(), 2);
});

test("an answer is asked for again when it is old or has been forgotten", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const source = counter();
  await shareRequest("a", source.load);
  t.mock.timers.tick(9_999);
  assert.equal(await shareRequest("a", source.load), 1);
  t.mock.timers.tick(1);
  assert.equal(await shareRequest("a", source.load), 2);
  forgetSharedRequests();
  assert.equal(await shareRequest("a", source.load), 3);
});

test("a failed request is not kept", async () => {
  const source = counter(async (count) => {
    if (count === 1) throw new Error("offline");
    return count;
  });
  await assert.rejects(shareRequest("a", source.load), /offline/);
  assert.equal(await shareRequest("a", source.load), 2);
});
