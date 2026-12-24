import { createHash, randomBytes } from "node:crypto";

// RAPT does not document the Data Stream format. This accepts the format seen in use,
// {"event":"telemetry","deviceId":"…","data":{"temperature":20.5,"gravity":1.0505,…}}, and the flat
// field names from RAPT's older webhooks.

export const MAX_RAPT_BODY_LENGTH = 16 * 1024;
export const MAX_RAPT_DEVICES = 50;
const READING_WINDOW_MS = 10 * 60 * 1000;
const TEMPERATURE_WINDOW_MS = 60 * 60 * 1000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface RaptStreamReading {
  deviceId: string;
  name: string | null;
  gravity: number | null;
  temperatureC: number | null;
  targetTemperatureC: number | null;
  battery: number | null;
}

export function createRaptStreamToken() {
  return randomBytes(32).toString("base64url");
}

export function isRaptStreamToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const number = Number(value.trim().replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function round(value: number, decimals: number) {
  return Number(value.toFixed(decimals));
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength).trim() || null;
}

// Lists field names and types without values, to find out what RAPT sent when it could not be read.
export function describeRaptPayload(body: unknown) {
  if (!isRecord(body)) return Array.isArray(body) ? "list" : typeof body;
  const describe = (record: Record<string, unknown>, prefix = ""): string[] =>
    Object.entries(record).slice(0, 30).flatMap(([key, value]) => {
      const name = `${prefix}${key.replace(/[^\w.-]/g, "").slice(0, 40)}`;
      if (isRecord(value) && !prefix) return describe(value, `${name}.`);
      return [`${name}: ${Array.isArray(value) ? "list" : value === null ? "empty" : typeof value}`];
    });
  return describe(body).join(", ").slice(0, 500) || "empty";
}

/** Returns null when the message holds no reading Batchlogg can use. */
export function parseRaptStream(body: unknown): RaptStreamReading | null {
  if (!isRecord(body)) return null;
  const fields = new Map<string, unknown>();
  for (const source of [body, isRecord(body.data) ? body.data : {}]) {
    for (const [key, value] of Object.entries(source)) {
      fields.set(key.toLowerCase().replace(/[^a-z]/g, ""), value);
    }
  }
  const pick = (...names: string[]) => names.map((name) => fields.get(name)).find((value) => value != null);

  const event = pick("event");
  if (typeof event === "string" && event.trim().toLowerCase() !== "telemetry") return null;

  const deviceId = cleanText(pick("deviceid"), 121)?.toLowerCase();
  // "@device_id" is a placeholder that RAPT did not fill in.
  if (!deviceId || deviceId.length > 120 || deviceId.startsWith("@")) return null;

  const isFahrenheit = /^°?f/i.test(String(pick("tempunit", "tempunits", "temperatureunit") ?? "").trim());
  const temperature = (value: unknown) => {
    const number = toNumber(value);
    if (number === null) return null;
    const celsius = isFahrenheit ? ((number - 32) * 5) / 9 : number;
    return celsius >= -20 && celsius <= 110 ? round(celsius, 2) : null;
  };
  // Sent as SG (1.050) or as gravity points (1050).
  const rawGravity = toNumber(pick("gravity", "specificgravity", "sg"));
  const sg = rawGravity !== null && rawGravity > 100 ? rawGravity / 1000 : rawGravity;
  const gravity = sg !== null && sg >= 0.98 && sg <= 1.2 ? round(sg, 4) : null;
  const temperatureC = temperature(pick("temperature", "temp"));
  if (gravity === null && temperatureC === null) return null;
  // A gravity that cannot be right must be reported as a problem, not hidden behind a good temperature.
  if (rawGravity && gravity === null) return null;

  const battery = toNumber(pick("battery"));
  const name = cleanText(pick("devicename"), 80);
  return {
    deviceId,
    name: name?.startsWith("@") ? null : name,
    gravity,
    temperatureC,
    targetTemperatureC: temperature(pick("targettemperature", "targettemp")),
    battery: battery !== null && battery >= 0 && battery <= 100 ? round(battery, 2) : null,
  };
}

// RAPT sends at most every 15 minutes, so two messages within one window are the same reading sent again.
export function raptReadingId(deviceRowId: string, now = Date.now()) {
  return windowId(deviceRowId, READING_WINDOW_MS, now);
}

// Keeps one temperature an hour for each device and batch.
export function raptTemperatureId(deviceRowId: string, batchId: string, now = Date.now()) {
  return windowId(`${deviceRowId}:${batchId}`, TEMPERATURE_WINDOW_MS, now);
}

function windowId(key: string, windowMs: number, now: number) {
  const hex = createHash("sha256").update(`${key}:${Math.floor(now / windowMs)}`).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join("-");
}

export function raptDeviceName(name: string | null, externalId: string) {
  return name ?? `RAPT ${externalId.slice(-4).toUpperCase()}`;
}
