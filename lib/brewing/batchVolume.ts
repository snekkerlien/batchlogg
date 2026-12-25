type VolumeBatch = {
  volume_l?: number | string | null;
  secondary_volume_l?: number | string | null;
  conditioning_volume_l?: number | string | null;
};

// People measure in different units, so a volume may be off by the rounding.
const ROUNDING_L = 0.005;

/** What is in the vessel now. The volume at the start stays in volume_l, which the recipe is based on. */
export function currentVolume(batch: VolumeBatch) {
  return Number(batch.conditioning_volume_l ?? batch.secondary_volume_l ?? batch.volume_l ?? 0);
}

/** What was left behind when racking, or 0 when no volume was entered. */
export function rackingLoss(batch: VolumeBatch) {
  return Math.max(0, Math.round((Number(batch.volume_l ?? 0) - currentVolume(batch)) * 1e4) / 1e4);
}

/** Reads an optional transferred volume. Null when it is empty, undefined when it cannot be right. */
export function parseTransferredVolume(value: unknown, available: number): number | null | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;
  const volume = Number(text);
  if (!Number.isFinite(volume) || volume <= 0 || volume > available + ROUNDING_L) return undefined;
  return Math.min(volume, available);
}
