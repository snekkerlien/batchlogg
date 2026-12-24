export const MAX_PICTURE_BYTES = 400 * 1024;
export const FIRST_INTERVAL_MINUTES = 60;
// How soon Connect asks again when the camera has no batch that can get pictures.
export const NO_BATCH_RETRY_SECONDS = 10 * 60;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The JPEG in a base64 string, or null when it is not one or is too large. */
export function decodePicture(value: unknown): Buffer | null {
  if (typeof value !== "string" || value.length > Math.ceil(MAX_PICTURE_BYTES / 3) * 4) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64");
  const isJpeg =
    bytes.length > 4 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  return isJpeg && bytes.length <= MAX_PICTURE_BYTES ? bytes : null;
}

/** Seconds until the camera should take its next picture; 0 when it is time. */
export function secondsUntilNextPicture(lastTakenAt: string | null, intervalMinutes: number, now = Date.now()) {
  if (!lastTakenAt) return 0;
  const seconds = Math.ceil((Date.parse(lastTakenAt) + intervalMinutes * 60_000 - now) / 1000);
  // The database accepts a picture up to a minute early.
  return seconds <= 60 ? 0 : seconds;
}

/** Day 1 is the day the batch was started. Null when the start is unknown or later than the picture. */
export function fermentationDay(startDate: string | null, takenAt: string) {
  if (!startDate) return null;
  // A date without a time is that calendar day, wherever the viewer is.
  const start = new Date(/^\d{4}-\d{2}-\d{2}$/.test(startDate) ? `${startDate}T00:00:00` : startDate);
  const taken = new Date(takenAt);
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const number = Math.round((day(taken) - day(start)) / DAY_MS) + 1;
  return number >= 1 ? number : null;
}
