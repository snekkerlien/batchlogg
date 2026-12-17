import assert from "node:assert/strict";
import { test } from "node:test";
import { createBrewCamIceServers, STUN_ONLY_ICE_SERVERS } from "./iceServers.ts";

const cloudflareIceServers = [
  { urls: ["stun:stun.cloudflare.com:3478"] },
  {
    urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"],
    username: "user",
    credential: "secret",
  },
];

function respondWith(status, body, requests = []) {
  return async (url, init) => {
    requests.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
}

test("without a TURN key BrewCam stays direct only and does not call Cloudflare", async () => {
  const requests = [];
  const result = await createBrewCamIceServers({ keyId: "", apiToken: "token", fetchImpl: respondWith(201, {}, requests) });
  assert.deepEqual(result, { iceServers: STUN_ONLY_ICE_SERVERS, relay: false });
  assert.equal(requests.length, 0);
});

test("short-lived Cloudflare credentials are requested with the key secret and passed through", async () => {
  const requests = [];
  const result = await createBrewCamIceServers({
    keyId: "key/id",
    apiToken: " token ",
    fetchImpl: respondWith(201, { iceServers: cloudflareIceServers }, requests),
  });
  assert.deepEqual(result, { iceServers: cloudflareIceServers, relay: true });
  assert.equal(requests[0].url, "https://rtc.live.cloudflare.com/v1/turn/keys/key%2Fid/credentials/generate-ice-servers");
  assert.equal(requests[0].init.headers.Authorization, "Bearer token");
  assert.deepEqual(JSON.parse(requests[0].init.body), { ttl: 3600 });
});

test("Cloudflare errors and malformed responses fall back to direct only", async (t) => {
  t.mock.method(console, "error", () => {});
  const fallback = { iceServers: STUN_ONLY_ICE_SERVERS, relay: false };
  for (const fetchImpl of [
    respondWith(401, { iceServers: cloudflareIceServers }),
    respondWith(201, { iceServers: [{ urls: ["turn:turn.cloudflare.com:3478"] }] }),
    respondWith(201, { iceServers: [{ urls: ["https://example.com"], username: "u", credential: "c" }] }),
    respondWith(201, { iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }] }),
    async () => { throw new Error("offline"); },
  ]) {
    assert.deepEqual(await createBrewCamIceServers({ keyId: "key", apiToken: "token", fetchImpl }), fallback);
  }
});
