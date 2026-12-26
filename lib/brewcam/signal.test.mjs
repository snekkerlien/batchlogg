import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmSharing,
  needsConfirming,
  POLLED_TTL_MS,
  SIGNALED_TTL_MS,
  signalAccess,
  signalConnect,
  signalTopic,
} from "./signal.ts";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.example.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-secret";

const inFuture = (ms) => new Date(Date.now() + ms).toISOString();

function database() {
  const updates = [];
  return {
    updates,
    from: () => ({
      update: (values) => {
        const update = { values };
        updates.push(update);
        const query = {
          eq(column, value) {
            update[column] = value;
            return query;
          },
          then: (resolve) => resolve({ error: null }),
        };
        return query;
      },
    }),
  };
}

test("Connect gets its own topic and never the secret key", () => {
  const access = signalAccess("a");
  assert.equal(access.url, "wss://project.example.co/realtime/v1/websocket?apikey=anon&vsn=1.0.0");
  assert.match(access.topic, /^[0-9a-f]{64}$/);
  assert.notEqual(access.topic, signalTopic("b"));
  assert.ok(!JSON.stringify(access).includes("service-secret"));
});

test("a signal contains nothing about the camera", async () => {
  let sent;
  assert.equal(await signalConnect(["session-id"], async (_url, init) => {
    sent = init.body;
    return new Response(null, { status: 202 });
  }), true);
  assert.deepEqual(JSON.parse(sent).messages, [
    { topic: signalTopic("session-id"), event: "check", payload: {}, private: false },
  ]);
  assert.ok(!sent.includes("session-id"));
});

test("only cameras that have been silent are asked", () => {
  const now = Date.now();
  const at = (ms) => new Date(now + ms).toISOString();
  assert.equal(needsConfirming(at(SIGNALED_TTL_MS - 60_000), now), false);
  assert.equal(needsConfirming(at(SIGNALED_TTL_MS - 6 * 60_000), now), true);
  // Older versions of Connect check every 15 seconds.
  assert.equal(needsConfirming(at(POLLED_TTL_MS - 16_000), now), false);
  assert.equal(needsConfirming(at(POLLED_TTL_MS - 25_000), now), true);
});

test("a camera that does not answer disappears after a minute, but an answer is never overwritten", async () => {
  const db = database();
  const quiet = { id: "quiet", expires_at: inFuture(SIGNALED_TTL_MS - 600_000) };
  const polled = { id: "polled", expires_at: inFuture(30_000) };
  await confirmSharing(db, [quiet, polled], async () => new Response(null, { status: 202 }));
  assert.equal(db.updates.length, 1);
  assert.equal(db.updates[0].id, "quiet");
  assert.equal(db.updates[0].expires_at, quiet.expires_at);
  const left = new Date(db.updates[0].values.expires_at).getTime() - Date.now();
  assert.ok(left > 55_000 && left <= POLLED_TTL_MS);
});

test("cameras stay shared when the signal cannot be sent", async (t) => {
  t.mock.method(console, "error", () => {});
  const db = database();
  const session = { id: "a", expires_at: inFuture(SIGNALED_TTL_MS - 600_000) };
  await confirmSharing(db, [session], async () => new Response(null, { status: 500 }));
  await confirmSharing(db, [session], async () => { throw new Error("offline"); });
  assert.equal(db.updates.length, 0);
});
