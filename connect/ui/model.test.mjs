import assert from "node:assert/strict";
import test from "node:test";
import {
  ACCENT_PROPERTIES,
  DEFAULT_ACCENT_COLOR,
  WIFI_REPORT_INTERVAL_SECONDS,
  accentPalette,
  advanceSampleDevices,
  apiErrorKey,
  connectionProblems,
  contrastRatio,
  createSampleDevices,
  createSimulatedWifiDevice,
  deviceFromRecord,
  deviceWarnings,
  formatAge,
  formatGravityUnit,
  formatSyncAge,
  formatTemperatureUnit,
  kegScaleBatteryPercent,
  parseSession,
  serializeSession,
  validateLogin,
} from "./model.js";
import { STRINGS } from "./strings.js";

test("English and Norwegian define the same keys and placeholders", () => {
  assert.deepEqual(Object.keys(STRINGS.nb).sort(), Object.keys(STRINGS.en).sort());
  for (const key of Object.keys(STRINGS.en)) {
    const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
    assert.deepEqual(placeholders(STRINGS.nb[key]), placeholders(STRINGS.en[key]), key);
  }
});

test("Norwegian uses batch rather than parti", () => {
  for (const text of Object.values(STRINGS.nb)) assert.doesNotMatch(text, /parti/i);
});

test("login requires both fields and a valid email address", () => {
  assert.equal(validateLogin("", "secret"), "loginMissing");
  assert.equal(validateLogin("brewer@example.com", ""), "loginMissing");
  assert.equal(validateLogin("brewer@example", "secret"), "loginInvalidEmail");
  assert.equal(validateLogin(" brewer@example.com ", "secret"), null);
});

test("stored sessions round-trip and reject unknown or corrupt data", () => {
  assert.deepEqual(parseSession(serializeSession({ email: " Brewer@Example.com ", accentColor: "#3B82F6", avatarUrl: "https://example.com/a.png?t=1" })), {
    email: "brewer@example.com",
    accentColor: "#3b82f6",
    avatarUrl: "https://example.com/a.png?t=1",
  });
  assert.equal(parseSession(serializeSession({ email: "brewer@example.com" })).avatarUrl, null);
  assert.equal(parseSession(serializeSession({ email: "brewer@example.com", avatarUrl: "javascript:alert(1)" })).avatarUrl, null);
  assert.equal(parseSession(serializeSession({ email: "brewer@example.com", accentColor: "blue" })).accentColor, DEFAULT_ACCENT_COLOR);
  assert.equal(parseSession(null), null);
  assert.equal(parseSession("not json"), null);
  assert.equal(parseSession(JSON.stringify({ email: "brewer@example.com" })), null);
  assert.equal(parseSession(serializeSession({ email: "brewer@example.com" }).replace('"version":1', '"version":2')), null);
});

test("accent palettes keep text readable on Connect's dark surfaces", () => {
  assert.equal(accentPalette(DEFAULT_ACCENT_COLOR), null);
  assert.equal(accentPalette("not a color"), null);
  for (const color of ["#1e3a8a", "#ef4444", "#facc15", "#7c3aed"]) {
    const palette = accentPalette(color);
    assert.equal(palette["--green-500"], color);
    for (const shade of ["--green-300", "--green-400"]) {
      const rgb = [1, 3, 5].map((index) => Number.parseInt(palette[shade].slice(index, index + 2), 16));
      assert.ok(contrastRatio(rgb, [24, 24, 27]) >= 4.5, `${color} ${shade}`);
    }
    assert.deepEqual(Object.keys(palette).sort(), [...ACCENT_PROPERTIES].sort());
  }
  assert.equal(accentPalette("#facc15")["--on-green-500"], "#000000");
  assert.equal(accentPalette("#1e3a8a")["--on-green-600"], "#ffffff");
});

test("API error codes map to translated messages", () => {
  assert.equal(apiErrorKey("requiresPro"), "errorRequiresPro");
  assert.equal(apiErrorKey("somethingNew"), "errorServer");
  for (const language of ["en", "nb"]) assert.ok(STRINGS[language].errorTooManyComputers);
});

test("formatAge switches from seconds to minutes", () => {
  assert.equal(formatAge(42, STRINGS.en), "42 s ago");
  assert.equal(formatAge(610, STRINGS.nb), "for 10 min siden");
});

test("KegScale battery estimates are bounded and missing readings stay missing", () => {
  assert.equal(kegScaleBatteryPercent(3.0), 0);
  assert.equal(kegScaleBatteryPercent(3.6), 50);
  assert.equal(kegScaleBatteryPercent(3.972), 81);
  assert.equal(kegScaleBatteryPercent(4.2), 100);
  assert.equal(kegScaleBatteryPercent(2.8), 0);
  assert.equal(kegScaleBatteryPercent(4.3), 100);
  for (const value of [null, undefined, NaN, Infinity, "3.6"]) {
    assert.equal(kegScaleBatteryPercent(value), null);
  }
});

test("the last upload timer shows whole hours, minutes, and seconds in both languages", () => {
  assert.equal(formatSyncAge(59.9, STRINGS.en), "0 h 00 min 59 s ago");
  assert.equal(formatSyncAge(60, STRINGS.en), "0 h 01 min 00 s ago");
  assert.equal(formatSyncAge(90061, STRINGS.nb), "for 25 t 01 min 01 s siden");
  assert.equal(formatSyncAge(-1, STRINGS.nb), "for 0 t 00 min 00 s siden");
});

test("temperature and gravity settings format their selected units", () => {
  assert.equal(formatTemperatureUnit(20, "en-GB", "fahrenheit"), "68.0 °F");
  assert.equal(formatTemperatureUnit(20, "nb-NO", "celsius"), "20,0 °C");
  assert.equal(formatGravityUnit(1.05, "en-GB", "plato"), "12.4 °P");
  assert.equal(formatGravityUnit(1.05, "en-GB", "sg"), "1.050");
});

test("devices saved by the desktop app render with their age and without missing sensor warnings", () => {
  const record = {
    externalId: "ispindel-11795794",
    kind: "ispindel",
    transport: "wifi",
    name: "iSpindel002",
    gravityUnit: "plato",
    latest: { sg: 1.0443, temperatureC: null, batteryV: null, rssi: -85, atMs: 1_000 },
    history: [{ sg: 1.05, temperatureC: 18, batteryV: 4.1, rssi: -80, atMs: 0 }, { sg: 1.0443, temperatureC: null, batteryV: null, rssi: -85, atMs: 1_000 }],
  };
  const device = deviceFromRecord(record, 61_000);
  assert.equal(device.id, "ispindel-11795794");
  assert.equal(device.model, "iSpindel");
  assert.equal(device.secondsAgo, 60);
  assert.equal(device.batteryV, null);
  assert.deepEqual(device.history, [{ gravity: 1.05, temperatureC: 18 }, { gravity: 1.0443, temperatureC: null }]);
  assert.deepEqual(deviceWarnings(device), []);
  assert.deepEqual(deviceWarnings({ ...device, transport: "bluetooth", rssi: null, secondsAgo: 5 }), []);
});

test("temperature controllers have a target and no gravity", () => {
  const record = {
    externalId: "inkbird-1", kind: "inkbird", transport: "wifi", name: "Fridge",
    latest: { sg: null, temperatureC: 19.5, targetTemperatureC: 18, batteryV: null, rssi: null, atMs: 0 },
    history: [{ sg: null, temperatureC: 19.5, atMs: 0 }],
  };
  const device = deviceFromRecord(record, 0);
  assert.equal(device.model, "Inkbird ITC-308");
  assert.equal(device.gravity, null);
  assert.equal(device.hasGravity, false);
  assert.equal(device.targetTemperatureC, 18);
  assert.equal(deviceFromRecord({ ...record, history: [{ sg: 1.01, atMs: 0 }] }, 0).hasGravity, true);
});

test("connection warnings cover only connections in use", () => {
  const ok = { bluetooth: { listening: true }, wifi: { listening: true, address: "http://192.168.1.20:8085/readings" }, sync: { online: true }, devices: [], scaleCount: 0 };
  const down = { ...ok, bluetooth: { listening: false }, wifi: { listening: false } };
  assert.deepEqual(connectionProblems(ok), []);
  assert.deepEqual(connectionProblems({ ...ok, bluetooth: null, wifi: null }), []);
  assert.deepEqual(connectionProblems(down), ["bluetooth", "wifi"]);
  assert.deepEqual(connectionProblems({ ...down, devices: [{ transport: "wifi" }] }), ["wifi"]);
  assert.deepEqual(connectionProblems({ ...down, scaleCount: 1 }), ["bluetooth"]);
  assert.deepEqual(connectionProblems({ ...down, raptCount: 1 }), []);
  assert.deepEqual(connectionProblems({ ...ok, sync: { online: false } }), ["sync"]);
});

test("device warnings use transport-specific offline thresholds and sensor limits", () => {
  assert.deepEqual(deviceWarnings({ transport: "bluetooth", secondsAgo: 31, rssi: -80 }), ["deviceOffline", "weakSignal"]);
  assert.deepEqual(deviceWarnings({ transport: "wifi", secondsAgo: 1801, batteryV: 3.5 }), ["deviceOffline", "lowBattery"]);
  assert.deepEqual(deviceWarnings({ transport: "wifi", secondsAgo: 900, batteryV: 3.9 }), []);
});

test("sample Bluetooth devices refresh every tick while Wi-Fi devices wait for their interval", () => {
  const devices = createSampleDevices();
  const wifi = devices.find((device) => device.transport === "wifi");
  const next = advanceSampleDevices(devices, 5, () => 0.5);
  const nextWifi = next.find((device) => device.id === wifi.id);

  for (const device of next.filter((candidate) => candidate.transport === "bluetooth")) {
    assert.ok(device.secondsAgo < 5);
  }
  assert.equal(nextWifi.secondsAgo, wifi.secondsAgo + 5);
  assert.equal(nextWifi.gravity, wifi.gravity);

  const reported = advanceSampleDevices([{ ...wifi, secondsAgo: WIFI_REPORT_INTERVAL_SECONDS - 1 }], 5, () => 0.5)[0];
  assert.equal(reported.secondsAgo, 0);
  assert.ok(reported.gravity < wifi.gravity);
  assert.equal(reported.batchId, wifi.batchId);
});

test("the simulated GravityMon produces successive Wi-Fi readings and preserves batch assignment", () => {
  const first = createSimulatedWifiDevice();
  const next = createSimulatedWifiDevice({ ...first, batchId: "b13" });

  assert.equal(first.transport, "wifi");
  assert.equal(first.batchId, null);
  assert.equal(first.isSimulated, true);
  assert.equal(first.gravity, 1.046);
  assert.ok(next.gravity < first.gravity);
  assert.equal(next.batchId, "b13");
  assert.equal(next.history.length, 2);
  assert.equal(next.history[1].gravity, next.gravity);
});
