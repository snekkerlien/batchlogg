export const MAX_READINGS_PER_UPLOAD = 100;
export const DEVICE_KINDS = [
  "tilt",
  "ispindel",
  "gravitymon",
  "brewfather",
  "brewpiless",
  "brewblox",
  "inkbird",
  "other",
] as const;
export const DEVICE_TRANSPORTS = ["bluetooth", "wifi"] as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_READING_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export type ConnectDeviceKind = (typeof DEVICE_KINDS)[number];
export type ConnectDeviceTransport = (typeof DEVICE_TRANSPORTS)[number];

export interface ConnectReading {
  id: string;
  // The batch chosen in Connect 0.1.4 or older. Null when the batch is chosen in Batchlogg.
  batchId: string | null;
  // The batch the device had before Connect was updated, used until it is connected in Batchlogg.
  initialBatchId: string | null;
  // Null for temperature controllers, which always have a temperature.
  sg: number | null;
  temperatureC: number | null;
  targetTemperatureC: number | null;
  batteryV: number | null;
  rssi: number | null;
  recordedAt: string;
  device: {
    externalId: string;
    kind: ConnectDeviceKind;
    transport: ConnectDeviceTransport;
    name: string;
  };
}

export interface RejectedReading {
  id: string | null;
  reason: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  return text.length > 0 && text.length <= maxLength ? text : null;
}

// Details that are nice to have never reject a reading.
function optionalNumber(value: unknown, min: number, max: number, decimals: number) {
  return typeof value === "number" && value >= min && value <= max
    ? Number(value.toFixed(decimals))
    : null;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function parseConnectReading(
  value: unknown,
  now = Date.now()
): { reading: ConnectReading } | { rejected: RejectedReading } {
  if (!isRecord(value)) return { rejected: { id: null, reason: "invalid_reading" } };
  const id = isUuid(value.id) ? value.id.toLowerCase() : null;
  if (!id) return { rejected: { id: null, reason: "invalid_id" } };
  const reject = (reason: string) => ({ rejected: { id, reason } });

  const batchId = value.batchId ?? null;
  if (batchId !== null && !isUuid(batchId)) return reject("invalid_batch");
  const temperatureC = value.temperatureC ?? null;
  const sg = value.sg ?? null;
  if (sg === null ? temperatureC === null : typeof sg !== "number" || !(sg >= 0.98 && sg <= 1.2)) {
    return reject("invalid_sg");
  }
  if (
    temperatureC !== null &&
    (typeof temperatureC !== "number" || !Number.isFinite(temperatureC) || temperatureC < -20 || temperatureC > 110)
  ) {
    return reject("invalid_temperature");
  }
  const recordedAt = typeof value.recordedAt === "string" ? Date.parse(value.recordedAt) : Number.NaN;
  if (!Number.isFinite(recordedAt)) return reject("invalid_time");
  if (recordedAt > now + MAX_CLOCK_SKEW_MS) return reject("time_in_future");
  if (recordedAt < now - MAX_READING_AGE_MS) return reject("too_old");

  if (!isRecord(value.device)) return reject("invalid_device");
  const externalId = cleanText(value.device.externalId, 120);
  const name = cleanText(value.device.name, 80);
  const kind = value.device.kind;
  const transport = value.device.transport;
  if (
    !externalId ||
    !name ||
    !DEVICE_KINDS.includes(kind as ConnectDeviceKind) ||
    !DEVICE_TRANSPORTS.includes(transport as ConnectDeviceTransport)
  ) {
    return reject("invalid_device");
  }

  return {
    reading: {
      id,
      batchId: batchId === null ? null : batchId.toLowerCase(),
      initialBatchId: isUuid(value.initialBatchId) ? value.initialBatchId.toLowerCase() : null,
      sg: sg === null ? null : Math.round(Number(sg) * 10000) / 10000,
      temperatureC: temperatureC === null ? null : Math.round(temperatureC * 100) / 100,
      targetTemperatureC: optionalNumber(value.targetTemperatureC, -20, 110, 2),
      batteryV: optionalNumber(value.batteryV, 0, 10, 2),
      rssi: optionalNumber(value.rssi, -200, 50, 0),
      recordedAt: new Date(recordedAt).toISOString(),
      device: {
        externalId,
        kind: kind as ConnectDeviceKind,
        transport: transport as ConnectDeviceTransport,
        name,
      },
    },
  };
}

export function parseConnectUpload(body: unknown, now = Date.now()) {
  if (!isRecord(body) || !Array.isArray(body.readings)) {
    return { error: "A readings list is required" } as const;
  }
  if (body.readings.length === 0 || body.readings.length > MAX_READINGS_PER_UPLOAD) {
    return { error: "Send between 1 and 100 readings at a time" } as const;
  }

  const readings: ConnectReading[] = [];
  const rejected: RejectedReading[] = [];
  const seen = new Set<string>();
  for (const item of body.readings) {
    const result = parseConnectReading(item, now);
    if ("rejected" in result) {
      rejected.push(result.rejected);
    } else if (seen.has(result.reading.id)) {
      rejected.push({ id: result.reading.id, reason: "duplicate_id" });
    } else {
      seen.add(result.reading.id);
      readings.push(result.reading);
    }
  }
  return { readings, rejected } as const;
}

export function cleanComputerName(value: unknown) {
  return cleanText(value, 80) ?? "Windows computer";
}
