import assert from "node:assert/strict";
import { test } from "node:test";
import { parseScaleReports } from "./scales.ts";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const KEG = "a1111111-1111-4111-8111-111111111111";
const scale = {
  externalId: "kegscale-1",
  name: " Keg  scale ",
  initialContainerId: KEG.toUpperCase(),
  grossWeightKg: 17.4,
  batteryV: 3.912,
  recordedAt: "2026-12-24T11:59:00Z",
};

test("keeps the latest weight of each scale", () => {
  const { reports } = parseScaleReports(
    { scales: [{ ...scale, grossWeightKg: 12, recordedAt: "2026-12-24T11:50:00Z" }, scale] },
    NOW
  );
  assert.deepEqual(reports, [
    {
      externalId: "kegscale-1",
      name: "Keg scale",
      initialContainerId: KEG,
      grossWeightKg: 17.4,
      remainingL: null,
      batteryV: 3.91,
      recordedAt: "2026-12-24T11:59:00.000Z",
    },
  ]);
  const [plain] = parseScaleReports({ scales: [{ ...scale, initialContainerId: "x", batteryV: 99 }] }, NOW).reports;
  assert.equal(plain.initialContainerId, null);
  assert.equal(plain.batteryV, null);
});

test("accepts litres from a flow meter instead of a weight", () => {
  const [meter] = parseScaleReports(
    { scales: [{ ...scale, externalId: "kegtron-1", grossWeightKg: undefined, remainingL: 14.75 }] },
    NOW
  ).reports;
  assert.equal(meter.remainingL, 14.75);
  assert.equal(meter.grossWeightKg, null);
});

test("rejects uploads that make no sense", () => {
  for (const scales of [
    undefined,
    [],
    [null],
    Array(41).fill(scale),
    [{ ...scale, externalId: "" }],
    [{ ...scale, name: "x".repeat(81) }],
    [{ ...scale, grossWeightKg: "17" }],
    [{ ...scale, grossWeightKg: 251 }],
    [{ ...scale, remainingL: 5 }],
    [{ ...scale, grossWeightKg: undefined }],
    [{ ...scale, grossWeightKg: undefined, remainingL: -1 }],
    [{ ...scale, recordedAt: "2026-12-24T12:06:00Z" }],
  ]) {
    assert.deepEqual(parseScaleReports({ scales }, NOW), { error: "Invalid scale readings" });
  }
});
