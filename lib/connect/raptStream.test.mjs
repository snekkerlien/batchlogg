import assert from "node:assert/strict";
import { test } from "node:test";
import { describeRaptPayload, parseRaptStream, raptReadingId, raptTemperatureId } from "./raptStream.ts";

const observed = {
  event: "telemetry",
  deviceId: "123E4567-E89B-12D3-A456-426614174000",
  data: { temperature: 20.5, gravity: 1.0505, battery: 85.2, rssi: -70.4 },
};

test("reads the Data Stream format seen in use", () => {
  assert.deepEqual(parseRaptStream(observed), {
    deviceId: "123e4567-e89b-12d3-a456-426614174000",
    name: null,
    gravity: 1.0505,
    temperatureC: 20.5,
    targetTemperatureC: null,
    battery: 85.2,
  });
});

test("reads flat text fields, gravity points and Fahrenheit", () => {
  const reading = parseRaptStream({
    device_id: "pill-1", device_name: " My  Pill ", temperature: "68", gravity: "1050.5", temp_unit: "F", battery: "90",
  });
  assert.deepEqual(reading, {
    deviceId: "pill-1", name: "My Pill", gravity: 1.0505, temperatureC: 20, targetTemperatureC: null, battery: 90,
  });
});

test("a controller has no gravity", () => {
  const reading = parseRaptStream({ deviceId: "c1", data: { temperature: 18, targetTemperature: 19, gravity: 0 } });
  assert.equal(reading.gravity, null);
  assert.equal(reading.targetTemperatureC, 19);
});

test("rejects messages without a usable reading", () => {
  for (const body of [
    null, undefined, "text", [], {},
    { ...observed, event: "alert" },
    { ...observed, deviceId: undefined },
    { device_id: "@device_id", temperature: "20" },
    { device_id: "x".repeat(121), temperature: 20 },
    { deviceId: "p", data: { temperature: "@temperature" } },
    { deviceId: "p", data: { temperature: 20, gravity: 12.5 } },
    { deviceId: "p", data: { temperature: 500 } },
  ]) assert.equal(parseRaptStream(body), null, JSON.stringify(body));
});

test("describes an unreadable message without its values", () => {
  const text = describeRaptPayload({ event: "secret", data: { gravity: "private", nested: { a: 1 } } });
  assert.equal(text, "event: string, data.gravity: string, data.nested: object");
  assert.ok(describeRaptPayload(Object.fromEntries(Array.from({ length: 90 }, (_, i) => ["k".repeat(39) + i, 1]))).length <= 500);
});

test("a repeated message gets the same reading ID and the next one a new ID", () => {
  const start = 1_000 * 600_000;
  assert.equal(raptReadingId("a", start), raptReadingId("a", start + 5_000));
  assert.notEqual(raptReadingId("a", start), raptReadingId("a", start + 15 * 60_000));
  assert.notEqual(raptReadingId("a", start), raptReadingId("b", start));
  assert.match(raptReadingId("a", start), /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

test("temperatures are kept once an hour for each device and batch", () => {
  const start = 1_000 * 3_600_000;
  assert.equal(raptTemperatureId("a", "b1", start), raptTemperatureId("a", "b1", start + 45 * 60_000));
  assert.notEqual(raptTemperatureId("a", "b1", start), raptTemperatureId("a", "b1", start + 60 * 60_000));
  assert.notEqual(raptTemperatureId("a", "b1", start), raptTemperatureId("a", "b2", start));
});
