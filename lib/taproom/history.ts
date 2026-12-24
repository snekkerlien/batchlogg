export type EmptiedKeg = {
  id: string;
  batch_id: string | null;
  keg_name: string;
  beer_name: string;
  abv: number | string | null;
  volume_l: number | string;
  pours: number;
  filled_at: string | null;
  tapped_at: string | null;
  emptied_at: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** How many days a keg was on tap, or null when the day it was tapped is unknown. */
export function daysOnTap(keg: Pick<EmptiedKeg, "tapped_at" | "emptied_at">) {
  if (!keg.tapped_at) return null;
  const days = Math.round(
    (Date.parse(keg.emptied_at.slice(0, 10)) - Date.parse(keg.tapped_at.slice(0, 10))) / DAY_MS
  );
  return Number.isFinite(days) && days >= 0 ? Math.max(1, days) : null;
}

/** The average time on tap, and the keg that was emptied at the highest pace for its size. */
export function summarizeKegs(kegs: EmptiedKeg[]) {
  let total = 0;
  let counted = 0;
  let fastest: { keg: EmptiedKeg; pace: number } | null = null;
  for (const keg of kegs) {
    const days = daysOnTap(keg);
    if (days === null) continue;
    total += days;
    counted += 1;
    const pace = Number(keg.volume_l) / days;
    if (!fastest || pace > fastest.pace) fastest = { keg, pace };
  }
  return {
    averageDays: counted ? Math.round(total / counted) : null,
    // One keg has nothing to be faster than.
    fastest: counted > 1 && fastest ? fastest.keg : null,
    litres: kegs.reduce((sum, keg) => sum + Number(keg.volume_l), 0),
  };
}
