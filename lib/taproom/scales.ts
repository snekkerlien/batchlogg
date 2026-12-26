// Same as MAX_TAPROOM_CONTAINERS; not imported so Node's test runner and tsc both accept this file.
const MAX_READINGS = 40;

export type ScaleReading = {
  containerId: string;
  grossWeightKg: number;
  recordedAt: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * Parses keg scale weights uploaded by Batchlogg Connect. Only the latest weight per container
 * matters, so a malformed upload fails as a whole instead of item by item.
 */
export function parseScaleUpload(
  body: unknown,
  now = Date.now()
): { readings: ScaleReading[] } | { error: string } {
  const list = (body as { readings?: unknown } | null)?.readings;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_READINGS) {
    return { error: "Invalid scale readings" };
  }
  const latest = new Map<string, ScaleReading>();
  for (const item of list) {
    const reading = item as Record<string, unknown> | null;
    const containerId = typeof reading?.containerId === "string" ? reading.containerId.toLowerCase() : "";
    const grossWeightKg = reading?.grossWeightKg;
    const recordedMs = typeof reading?.recordedAt === "string" ? Date.parse(reading.recordedAt) : NaN;
    if (
      !UUID_PATTERN.test(containerId) ||
      typeof grossWeightKg !== "number" ||
      !Number.isFinite(grossWeightKg) ||
      grossWeightKg < -10 ||
      grossWeightKg > 250 ||
      !Number.isFinite(recordedMs) ||
      recordedMs > now + MAX_CLOCK_SKEW_MS
    ) {
      return { error: "Invalid scale readings" };
    }
    const recordedAt = new Date(recordedMs).toISOString();
    const known = latest.get(containerId);
    if (!known || known.recordedAt < recordedAt) {
      latest.set(containerId, { containerId, grossWeightKg, recordedAt });
    }
  }
  return { readings: [...latest.values()] };
}

export type ScaleReport = {
  externalId: string;
  name: string;
  /** The container chosen in Connect before the choice moved to the Taproom. */
  initialContainerId: string | null;
  /** From a scale. */
  grossWeightKg: number | null;
  /** From a flow meter, which has no weight. */
  remainingL: number | null;
  batteryV: number | null;
  recordedAt: string;
};

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  return text.length > 0 && text.length <= maxLength ? text : null;
}

function isAmount(value: unknown, min: number, max: number): value is number | null {
  return value === null || (typeof value === "number" && value >= min && value <= max);
}

/** Parses the latest weight of every scale, or what a flow meter says is left, sent by Connect versions that leave the choice to Batchlogg. */
export function parseScaleReports(
  body: unknown,
  now = Date.now()
): { reports: ScaleReport[] } | { error: string } {
  const list = (body as { scales?: unknown } | null)?.scales;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_READINGS) {
    return { error: "Invalid scale readings" };
  }
  const latest = new Map<string, ScaleReport>();
  for (const item of list) {
    const scale = item as Record<string, unknown> | null;
    const externalId = cleanText(scale?.externalId, 120);
    const name = cleanText(scale?.name, 80);
    const grossWeightKg = scale?.grossWeightKg ?? null;
    const remainingL = scale?.remainingL ?? null;
    const batteryV = scale?.batteryV;
    const initial = typeof scale?.initialContainerId === "string" ? scale.initialContainerId.toLowerCase() : "";
    const recordedMs = typeof scale?.recordedAt === "string" ? Date.parse(scale.recordedAt) : NaN;
    if (
      !externalId ||
      !name ||
      (grossWeightKg === null) === (remainingL === null) ||
      !isAmount(grossWeightKg, -10, 250) ||
      !isAmount(remainingL, 0, 100) ||
      !Number.isFinite(recordedMs) ||
      recordedMs > now + MAX_CLOCK_SKEW_MS
    ) {
      return { error: "Invalid scale readings" };
    }
    const recordedAt = new Date(recordedMs).toISOString();
    const known = latest.get(externalId);
    if (known && known.recordedAt >= recordedAt) continue;
    latest.set(externalId, {
      externalId,
      name,
      initialContainerId: UUID_PATTERN.test(initial) ? initial : null,
      grossWeightKg,
      remainingL,
      batteryV:
        typeof batteryV === "number" && batteryV >= 0 && batteryV <= 10 ? Number(batteryV.toFixed(2)) : null,
      recordedAt,
    });
  }
  return { reports: [...latest.values()] };
}
