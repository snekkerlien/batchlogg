export function packagingVolumesExceedTotal(
  total: number,
  bottled: number | null,
  kegged: number | null
) {
  const packaged = (bottled ?? 0) + (kegged ?? 0);
  if (!Number.isFinite(packaged)) return true;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(total), Math.abs(packaged)) * 4;
  return packaged - total > tolerance;
}
