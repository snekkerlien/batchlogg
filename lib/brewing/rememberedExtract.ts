import { countMistakes, foldSpelling } from "@/lib/brewing/gravityEstimate";

/** The extract the brewer last entered for each malt, by name. */
export type RememberedExtracts = Map<string, string>;

const nameKey = (name: string) => name.trim().toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean).join(" ");

/** Reads the malts of recipes and batches, newest first, so the latest number for a malt is the one that counts. */
export function rememberExtracts(rows: { malts?: unknown }[]): RememberedExtracts {
  const remembered: RememberedExtracts = new Map();
  for (const row of rows) {
    for (const malt of Array.isArray(row.malts) ? row.malts : []) {
      const key = typeof malt?.name === "string" ? nameKey(malt.name) : "";
      const extract = String(malt?.extract ?? "").trim().replace(",", ".");
      const percent = Number(extract);
      if (key && extract && percent >= 0 && percent <= 100 && !remembered.has(key)) remembered.set(key, String(percent));
    }
  }
  return remembered;
}

/** One mistake in a long word is a typo. Numbers and short words must match, since Caramunich I and II are two malts. */
function isSameWord(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || /\d/.test(a + b)) return false;
  return countMistakes(foldSpelling(a), foldSpelling(b)) <= 1;
}

export function rememberedExtract(remembered: RememberedExtracts, name: string): string {
  const key = nameKey(name);
  if (!key) return "";
  const exact = remembered.get(key);
  if (exact !== undefined) return exact;
  const words = key.split(" ");
  const similar = new Set<string>();
  for (const [other, extract] of remembered) {
    const otherWords = other.split(" ");
    if (otherWords.length === words.length && words.every((word, index) => isSameWord(word, otherWords[index]))) similar.add(extract);
  }
  // Two similar malts with different numbers could be either one.
  return similar.size === 1 ? [...similar][0] : "";
}

/** A malt with a new name. The extract follows the name, unless the brewer typed one for this malt. */
export function renameMalt<Malt extends { name: string; extract: string }>(malt: Malt, name: string, remembered: RememberedExtracts): Malt {
  const filledIn = !malt.extract.trim() || malt.extract === rememberedExtract(remembered, malt.name);
  return { ...malt, name, extract: filledIn ? rememberedExtract(remembered, name) : malt.extract };
}
