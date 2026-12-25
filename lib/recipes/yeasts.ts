import { MAX_YEAST_PACKAGES } from "@/lib/brewing/yeastPackageCount";

export type Yeast = { name: string; count: number | null };
type YeastRow = { yeast?: unknown; yeast_package_count?: unknown; yeasts?: unknown } | Record<string, unknown>;

export const MAX_YEASTS = 20;

function packageCount(value: unknown) {
  const count = Number(value);
  return Number.isInteger(count) && count > 0 && count <= MAX_YEAST_PACKAGES ? count : null;
}

function parseYeasts(value: unknown): Yeast[] {
  let rows = value;
  if (typeof value === "string") {
    try {
      rows = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return (Array.isArray(rows) ? rows.slice(0, MAX_YEASTS) : []).map((row) => ({
    name: typeof row?.name === "string" ? row.name.trim().slice(0, 200) : "",
    count: packageCount(row?.count),
  }));
}

export function joinYeastNames(yeasts: Yeast[]) {
  return yeasts.map((yeast) => yeast.name.trim()).filter(Boolean).join(", ");
}

/** Every package together, or null when one of them is unknown. */
export function totalYeastPackages(yeasts: Yeast[]) {
  const named = yeasts.filter((yeast) => yeast.name.trim());
  return named.length > 0 && named.every((yeast) => yeast.count !== null)
    ? named.reduce((total, yeast) => total + (yeast.count ?? 0), 0)
    : null;
}

/**
 * The yeasts of a recipe or batch. The list only counts while it has the same names as the text,
 * since older versions of Batchlogg only change the text.
 */
export function readYeasts(row: YeastRow): Yeast[] {
  const text = typeof row.yeast === "string" ? row.yeast.trim() : "";
  if (!text) return [];
  const yeasts = parseYeasts(row.yeasts).filter((yeast) => yeast.name);
  return yeasts.length > 1 && joinYeastNames(yeasts) === text
    ? yeasts
    : [{ name: text, count: packageCount(row.yeast_package_count) }];
}

/** What to save next to the text from a form. Empty for one yeast, where the text is enough. */
export function yeastListColumn(yeast: unknown, yeastsJson: unknown): { yeasts?: Yeast[] } {
  const yeasts = readYeasts({ yeast, yeasts: yeastsJson });
  return yeasts.length > 1 ? { yeasts } : {};
}

/** The rows of a form in the order they are shown, empty ones included. */
export function yeastFormRows(yeast: unknown, yeastsJson: unknown): Yeast[] {
  const rows = parseYeasts(yeastsJson);
  return rows.length > 0 ? rows : readYeasts({ yeast });
}

/** The first one keeps the key from when a recipe only had one yeast. */
export function yeastSelectionKey(index: number) {
  return index === 0 ? "yeast" : `yeast:${index}`;
}

/** The number of packages of the yeast behind a key, or null when it is unknown. */
export function yeastCount(yeasts: Yeast[], key: string) {
  return yeasts.find((_, index) => yeastSelectionKey(index) === key)?.count ?? null;
}

export function isYeastSelectionKey(key: string) {
  return key === "yeast" || key.startsWith("yeast:");
}
