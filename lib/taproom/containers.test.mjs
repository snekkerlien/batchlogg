import assert from "node:assert/strict";
import test from "node:test";
import { fillPercent, isRunningLow, remainingFromLevel, remainingFromScale, validateContainer } from "./containers.ts";
import { parseScaleUpload } from "./scales.ts";

const keg = {
  name: "  Keg   1 ",
  status: "on_tap",
  capacity: "19",
  remaining: "12,5",
  tap_number: "3",
  batch_id: "6F1C2D3E-4A5B-4C6D-8E9F-0A1B2C3D4E5F",
  abv: "5.25",
  filled_at: "2026-01-31",
};

test("kegs accept form values and drop gas-only fields", () => {
  const result = validateContainer("keg", { ...keg, gas_type: "co2" });
  assert.ok("value" in result);
  assert.equal(result.value.name, "Keg 1");
  assert.equal(result.value.remaining, 12.5);
  assert.equal(result.value.tap_number, 3);
  assert.equal(result.value.abv, 5.3);
  assert.equal(result.value.batch_id, "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f");
  assert.equal(result.value.gas_type, null);
});

test("gas cylinders require a gas and never keep beer details", () => {
  assert.deepEqual(validateContainer("gas", { name: "CO2", status: "spare", capacity: 2.6 }), {
    error: "Choose a valid gas",
  });
  const result = validateContainer("gas", {
    name: "CO2",
    status: "in_use",
    capacity: 2.6,
    remaining: 1.3,
    gas_type: "co2",
    beer_name: "Stout",
    tap_number: 2,
  });
  assert.ok("value" in result);
  assert.equal(result.value.beer_name, null);
  assert.equal(result.value.tap_number, null);
});

test("containers reject invalid levels, statuses, taps and dates", () => {
  assert.deepEqual(validateContainer("keg", { ...keg, remaining: 19.5 }), {
    error: "The amount left must be between zero and the full size",
  });
  assert.deepEqual(validateContainer("keg", { ...keg, status: "in_use" }), {
    error: "Choose a valid status",
  });
  assert.deepEqual(validateContainer("keg", { ...keg, tap_number: 1.5 }), {
    error: "Tap numbers must be whole numbers from 1 to 99",
  });
  assert.deepEqual(validateContainer("keg", { ...keg, filled_at: "2026-02-30" }), {
    error: "Enter valid dates",
  });
  assert.deepEqual(validateContainer("keg", { ...keg, batch_id: "not-a-batch" }), {
    error: "Choose a valid batch",
  });
});

test("only containers in use are flagged as running low", () => {
  assert.equal(fillPercent(2, 19), 11);
  assert.equal(isRunningLow({ kind: "keg", status: "on_tap", remaining: 2, capacity: 19 }), true);
  assert.equal(isRunningLow({ kind: "keg", status: "filled", remaining: 2, capacity: 19 }), false);
  assert.equal(isRunningLow({ kind: "gas", status: "in_use", remaining: 0.5, capacity: 2.6 }), true);
  assert.equal(isRunningLow({ kind: "gas", status: "spare", remaining: 0.5, capacity: 2.6 }), false);
});

test("scale weights become remaining beer or gas after the tare weight", () => {
  const keg = { kind: "keg", capacity: 19, tare_weight_kg: 4.5 };
  assert.equal(remainingFromScale(keg, 14.6), 10);
  assert.equal(remainingFromScale(keg, 3.9), 0);
  assert.equal(remainingFromScale(keg, 40), 19);
  assert.equal(remainingFromLevel(keg, { weightKg: 14.6, remainingL: null }), 10);
  assert.equal(remainingFromLevel({ ...keg, tare_weight_kg: null }, { weightKg: null, remainingL: 14.753 }), 14.75);
  assert.equal(remainingFromLevel(keg, { weightKg: null, remainingL: 25 }), 19);
  assert.equal(remainingFromLevel({ ...keg, kind: "gas" }, { weightKg: null, remainingL: 5 }), null);
  assert.equal(remainingFromScale({ ...keg, tare_weight_kg: null }, 14.6), null);
  assert.equal(remainingFromScale({ kind: "gas", capacity: 2.6, tare_weight_kg: 3.8 }, 5.1), 1.3);
});

test("scale uploads keep the latest weight per container", () => {
  const id = "6F1C2D3E-4A5B-4C6D-8E9F-0A1B2C3D4E5F";
  const now = Date.parse("2026-12-18T12:00:00Z");
  const parsed = parseScaleUpload(
    {
      readings: [
        { containerId: id, grossWeightKg: 20, recordedAt: "2026-12-18T11:50:00Z" },
        { containerId: id, grossWeightKg: 18, recordedAt: "2026-12-18T11:55:00Z" },
      ],
    },
    now
  );
  assert.deepEqual(parsed, {
    readings: [{ containerId: id.toLowerCase(), grossWeightKg: 18, recordedAt: "2026-12-18T11:55:00.000Z" }],
  });
  const future = { containerId: id, grossWeightKg: 18, recordedAt: "2026-12-18T13:00:00Z" };
  assert.ok("error" in parseScaleUpload({ readings: [future] }, now));
  assert.ok("error" in parseScaleUpload({ readings: [{ ...future, recordedAt: "2026-12-18T11:00:00Z", containerId: "x" }] }, now));
  assert.ok("error" in parseScaleUpload({ readings: [] }, now));
});