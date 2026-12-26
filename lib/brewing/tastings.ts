/** Stands for the tasting note written when finishing the batch, which is stored on the batch itself. */
export const FINISH_NOTE_ID = "finish";
export const MAX_TASTING_LENGTH = 2000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** What is wrong with a dated tasting note, or null when it can be saved. */
export function tastingInputError(tastedAt: unknown, notes: unknown, now = Date.now()): string | null {
  const problem = "Enter a valid tasting date and notes up to 2000 characters.";
  if (typeof notes !== "string" || !notes.trim() || notes.trim().length > MAX_TASTING_LENGTH) return problem;
  if (typeof tastedAt !== "string" || !DATE_PATTERN.test(tastedAt)) return problem;
  const time = Date.parse(`${tastedAt}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== tastedAt) return problem;
  // It can already be tomorrow where the user is.
  return time > now + DAY_MS ? "The tasting date can't be in the future." : null;
}

export type DatedTasting = { id: string; tasted_at: string; notes: string; created_at: string };

/** The dated notes together with the one written when finishing the batch, newest first. */
export function mergeTastings(tastings: DatedTasting[], finishNote: string | null | undefined, finishedDate: string): DatedTasting[] {
  const all = finishNote?.trim()
    ? [...tastings, { id: FINISH_NOTE_ID, tasted_at: finishedDate.slice(0, 10), notes: finishNote, created_at: finishedDate }]
    : [...tastings];
  return all.sort((a, b) => b.tasted_at.localeCompare(a.tasted_at) || Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** Opens a finished batch in batch history with the tasting note form ready. */
export function tastingHref(batchId: string) {
  return `/batch-history?batchId=${encodeURIComponent(batchId)}&tasting=1`;
}
