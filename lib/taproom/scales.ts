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
