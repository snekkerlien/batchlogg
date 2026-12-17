import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseRaptAssignment,
  parseRaptTelemetryUpload,
} from "./rapt.ts";

const CONTROLLER_ID = "123e4567-e89b-12d3-a456-426614174000";
const BATCH_ID = "8f14e45f-ceea-4e7a-9b5b-3b6a1c2d4e5f";

function controller(id = CONTROLLER_ID) {
  return {
    id,
    name: "KL22927",
    serialNumber: "KL22927",
    connectionState: "Connected",
    temperature: 18.5,
    targetTemperature: 19,
    tempUnit: "C",
    lastActivityTime: "2026-12-17T22:00:00Z",
  };
}

test("parses temperature assignment data without accepting malformed readings", () => {
  const parsed = parseRaptAssignment({ controller: controller(), batchId: BATCH_ID });
  assert.equal(parsed.controller.id, CONTROLLER_ID);
  assert.equal(parsed.batchId, BATCH_ID);
  assert.deepEqual(
    parseRaptAssignment({ controller: controller(), batchId: null }),
    { controller: { ...controller(), lastActivityTime: "2026-12-17T22:00:00.000Z" }, batchId: null },
  );
  assert.ok(
    "error" in parseRaptAssignment({
      controller: { ...controller(), temperature: Number.POSITIVE_INFINITY },
      batchId: BATCH_ID,
    }),
  );
  assert.ok(
    "error" in parseRaptAssignment({ controller: controller(), batchId: "not-a-uuid" }),
  );
});

test("rejects duplicate controller IDs in telemetry uploads", () => {
  assert.ok("error" in parseRaptTelemetryUpload({
    controllers: [controller(), controller(CONTROLLER_ID.toUpperCase())],
  }));
  assert.deepEqual(parseRaptTelemetryUpload({ controllers: [] }), { controllers: [] });
});
