import type { PrintRow } from "@/lib/brewing/printSheet";
import { formatQuantity, temperatureText, type UnitSystem } from "@/lib/units";

export const VEGETABLES = "Vegetables";

/** Dry salt draws the liquid out of the vegetables. A brine is salt water they are covered with. */
export type SaltMethod = "dry" | "brine";
export type VegetableRow = { name: string; amount: string; unit: "g" };
/** Saved as the process of the recipe or batch, in liters and °C. */
export type VegetableProcess = {
  salt_method: SaltMethod;
  salt_percent: number | null;
  /** The vegetables weighed together, in grams. Null when each one has its own weight. */
  total_weight: number | null;
  water: number | null;
  temperature: number | null;
  days: number | null;
  target_ph: number | null;
};

export const DEFAULT_SALT: Record<SaltMethod, number> = { dry: 2, brine: 3 };
/** Less salt than this gives the unwanted bacteria a better chance. */
export const LOW_SALT = 2;
/** The limit food safety authorities use for acidified food. */
export const SAFE_PH = 4.6;
export const VEGETABLE_LIMITS = {
  weight: [0.01, 1_000_000],
  salt: [0.1, 25],
  water: [0.01, 10_000],
  temperature: [0, 45],
  days: [1, 730],
  ph: [2, 9],
} as const satisfies Record<string, readonly [number, number]>;
const MAX_ROWS = 40;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numberIn(value: unknown, [lowest, highest]: readonly [number, number]) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim().replace(",", ".");
  const number = Number(text);
  return text && Number.isFinite(number) && number >= lowest && number <= highest ? Math.round(number * 1000) / 1000 : null;
}

export function readVegetableProcess(value: unknown): VegetableProcess {
  const process = record(value);
  const method = process.salt_method === "brine" ? "brine" : "dry";
  return {
    salt_method: method,
    salt_percent: numberIn(process.salt_percent, VEGETABLE_LIMITS.salt),
    total_weight: numberIn(process.total_weight, VEGETABLE_LIMITS.weight),
    water: numberIn(process.water, VEGETABLE_LIMITS.water),
    temperature: numberIn(process.temperature, VEGETABLE_LIMITS.temperature),
    days: numberIn(process.days, VEGETABLE_LIMITS.days),
    target_ph: numberIn(process.target_ph, VEGETABLE_LIMITS.ph),
  };
}

export function readVegetableRows(value: unknown): VegetableRow[] {
  return (Array.isArray(value) ? value : []).slice(0, MAX_ROWS).map(record).map((row) => {
    const weight = numberIn(row.amount, VEGETABLE_LIMITS.weight);
    return {
      name: typeof row.name === "string" ? row.name.trim().slice(0, 80) : "",
      amount: weight === null ? "" : String(weight),
      unit: "g" as const,
    };
  }).filter((row) => row.name || row.amount);
}

/** Reads what the vegetable fields of a form sent. */
export function readVegetableForm(value: unknown) {
  let sent: unknown = value;
  if (typeof value === "string") {
    try {
      sent = JSON.parse(value);
    } catch {
      sent = null;
    }
  }
  const brew_process = readVegetableProcess(record(sent).process);
  const rows = readVegetableRows(record(sent).ingredients);
  // Only one of the two ways of weighing is saved.
  const ingredients = brew_process.total_weight === null
    ? rows
    : rows.filter((row) => row.name).map((row) => ({ ...row, amount: "" }));
  return { ingredients, brew_process };
}

/** The salt in grams, from the total weight of the vegetables and the water, since the salt evens out between them. */
export function saltNeeded(ingredients: unknown, value: unknown) {
  const process = readVegetableProcess(value);
  const vegetables = process.total_weight ?? readVegetableRows(ingredients).reduce((sum, row) => sum + Number(row.amount), 0);
  const salted = vegetables + (process.water ?? 0) * 1000;
  return {
    vegetables,
    salted,
    salt: process.salt_percent !== null && salted > 0 ? Math.round(salted * process.salt_percent) / 100 : null,
  };
}

export function scaleVegetableProcess(value: unknown, factor: number): VegetableProcess {
  const process = readVegetableProcess(value);
  const scaled = (amount: number | null) => (amount === null ? null : Math.round(amount * factor * 1000) / 1000);
  return { ...process, total_weight: scaled(process.total_weight), water: scaled(process.water) };
}

type Recipe = { ingredients?: unknown; brew_process?: unknown };
type Translate = (key: string) => string;

/** Everything that is weighed: the vegetables, then the water and the salt. */
export function vegetableIngredients(recipe: Recipe, system: UnitSystem, t: Translate): PrintRow[] {
  const process = readVegetableProcess(recipe.brew_process);
  const { salt } = saltNeeded(recipe.ingredients, process);
  return [
    ...readVegetableRows(recipe.ingredients).map((row) => ({
      name: row.name, detail: "", amount: row.amount ? formatQuantity("g", row.amount, system) ?? "" : "",
    })),
    ...(process.total_weight === null ? [] : [{ name: t("Combined weight"), detail: "", amount: formatQuantity("g", process.total_weight, system) ?? "" }]),
    ...(process.water === null ? [] : [{ name: t("Water"), detail: "", amount: formatQuantity("volume", process.water, system) ?? "" }]),
    ...(process.salt_percent === null ? [] : [{
      name: t("Salt without iodine"), detail: `${process.salt_percent}%`, amount: salt === null ? "" : formatQuantity("g", salt, system) ?? "",
    }]),
  ];
}

export function vegetablePlan(recipe: Recipe, system: UnitSystem, t: Translate): [string, string][] {
  const process = readVegetableProcess(recipe.brew_process);
  const rows: [string, string | null][] = [
    [t("Salting method"), t(process.salt_method === "brine" ? "Brine" : "Dry salt")],
    [t("Salt"), process.salt_percent === null ? null : `${process.salt_percent}%`],
    [t("Temperature"), process.temperature === null ? null : temperatureText(process.temperature, system)],
    [t("Fermentation time"), process.days === null ? null : process.days === 1 ? t("1 day") : t("{count} days").replace("{count}", String(process.days))],
    [t("Target pH"), process.target_ph === null ? null : String(process.target_ph)],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

export type PhReading = { id: string; ph: number; time: string };

/** A pH reading is saved as a batch note, so it is shown, shared and exported like the other notes. */
export function phNote(ph: number, temperature: number | null, comment: string) {
  return `pH ${ph}${temperature === null ? "" : ` · ${temperature} °C`}${comment.trim() ? `\n${comment.trim()}` : ""}`;
}

/** The readings among the notes of a batch, oldest first. */
export function phReadings(notes: { id: string; note?: string | null; created_at: string }[]): PhReading[] {
  return notes.flatMap((note) => {
    const ph = numberIn(/^pH (\d+(?:[.,]\d+)?)(?=\s|$)/.exec(note.note ?? "")?.[1], VEGETABLE_LIMITS.ph);
    return ph === null ? [] : [{ id: note.id, ph, time: note.created_at }];
  }).sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
}
