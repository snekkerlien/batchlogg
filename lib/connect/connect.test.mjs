import assert from "node:assert/strict";
import { test } from "node:test";
import { batchAt } from "./deviceLinks.ts";
import { parseConnectUpload } from "./readings.ts";
import {
  createConnectToken,
  hashConnectToken,
  isConnectSessionExpired,
  isConnectToken,
} from "./tokens.ts";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const BATCH = "8f14e45f-ceea-4e7a-9b5b-3b6a1c2d4e5f";

function reading(overrides = {}) {
  return {
    id: "1c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b",
    batchId: BATCH,
    sg: 1.0123,
    temperatureC: 19.456,
    recordedAt: "2026-12-17T11:55:00Z",
    device: { externalId: "tilt-red", kind: "tilt", transport: "bluetooth", name: " Red   Tilt " },
    ...overrides,
  };
}

test("accepts a valid reading and normalizes it", () => {
  const result = parseConnectUpload({ readings: [reading()] }, NOW);
  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.readings[0], {
    id: "1c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b",
    batchId: BATCH,
    initialBatchId: null,
    sg: 1.0123,
    temperatureC: 19.46,
    targetTemperatureC: null,
    batteryV: null,
    rssi: null,
    recordedAt: "2026-12-17T11:55:00.000Z",
    device: { externalId: "tilt-red", kind: "tilt", transport: "bluetooth", name: "Red Tilt" },
  });
});

test("accepts readings without a batch and drops unusable details", () => {
  const { readings } = parseConnectUpload(
    { readings: [reading({ batchId: undefined, initialBatchId: "x", batteryV: 4.123, rssi: "strong" })] },
    NOW
  );
  assert.equal(readings[0].batchId, null);
  assert.equal(readings[0].initialBatchId, null);
  assert.equal(readings[0].batteryV, 4.12);
  assert.equal(readings[0].rssi, null);
});

test("a reading belongs to the batch the device was connected to at that time", () => {
  const link = (batch_id, started_at, ended_at) => ({ device_id: "d", batch_id, started_at, ended_at });
  const links = [
    link("new", "2026-12-17T10:00:00+00:00", null),
    link("old", "2026-12-15T10:00:00+00:00", "2026-12-16T10:00:00+00:00"),
  ];
  assert.equal(batchAt(links, "d", "2026-12-17T10:00:00.000Z"), "new");
  assert.equal(batchAt(links, "d", "2026-12-15T12:00:00.000Z"), "old");
  assert.equal(batchAt(links, "d", "2026-12-16T10:00:00.000Z"), null);
  assert.equal(batchAt(links, "d", "2026-12-14T10:00:00.000Z"), null);
  assert.equal(batchAt(links, "other", "2026-12-17T12:00:00.000Z"), null);
});

test("rejects individual bad readings without failing the upload", () => {
  const result = parseConnectUpload(
    {
      readings: [
        reading(),
        reading(),
        reading({ id: "2c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", sg: 1.5 }),
        reading({ id: "3c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", recordedAt: "2026-12-17T12:30:00Z" }),
        reading({ id: "4c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", recordedAt: "2026-10-01T00:00:00Z" }),
        reading({ id: "5c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", device: { externalId: "x", kind: "phone", transport: "wifi", name: "x" } }),
        reading({ id: "6c9a6e1e-2f6d-4a77-8a1b-6c3d2e1f0a9b", temperatureC: "20" }),
        reading({ id: "not-a-uuid" }),
      ],
    },
    NOW
  );
  assert.equal(result.readings.length, 1);
  assert.deepEqual(
    result.rejected.map((item) => item.reason),
    ["duplicate_id", "invalid_sg", "time_in_future", "too_old", "invalid_device", "invalid_temperature", "invalid_id"]
  );
});

test("rejects empty and oversized uploads", () => {
  assert.ok("error" in parseConnectUpload({ readings: [] }, NOW));
  assert.ok("error" in parseConnectUpload({ readings: Array.from({ length: 101 }, () => reading()) }, NOW));
  assert.ok("error" in parseConnectUpload(null, NOW));
});

test("Connect tokens are random, recognisable and stored only as hashes", () => {
  const first = createConnectToken();
  const second = createConnectToken();
  assert.ok(isConnectToken(first.token));
  assert.notEqual(first.token, second.token);
  assert.equal(first.hash, hashConnectToken(first.token));
  assert.match(first.hash, /^[0-9a-f]{64}$/);
  assert.equal(isConnectToken("eyJhbGciOiJIUzI1NiJ9.e30.x"), false);
});

test("Connect sessions expire after 90 idle days", () => {
  assert.equal(isConnectSessionExpired("2026-10-01T00:00:00Z", NOW), false);
  assert.equal(isConnectSessionExpired("2026-09-01T00:00:00Z", NOW), true);
});
