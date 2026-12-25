import type { PrintGroup, PrintRow } from "@/lib/brewing/printSheet";
import { formatQuantity, temperatureText, type UnitSystem } from "@/lib/units";

export type MashStep = { name: string; temperature: number | null; minutes: number | null };
export type FermentationStep = { temperature: number | null; days: number | null };

/** How an all-grain beer is brewed, in liters and °C. */
export type BrewProcess = {
  mash_steps: MashStep[];
  mash_water: number | null;
  mash_ph: number | null;
  sparge_water: number | null;
  sparge_temperature: number | null;
  efficiency: number | null;
  fermentation_steps: FermentationStep[];
  attenuation: number | null;
  carbonation: number | null;
};

export const MAX_PROCESS_STEPS = 12;

/** What the fields accept. Anything outside is left out when it is saved. */
export const PROCESS_LIMITS = {
  mashTemperature: [20, 100],
  mashMinutes: [1, 480],
  water: [0.01, 10_000],
  ph: [3, 9],
  spargeTemperature: [0, 100],
  efficiency: [1, 100],
  fermentationTemperature: [-5, 50],
  days: [1, 730],
  attenuation: [1, 100],
  carbonation: [0.1, 6],
} as const satisfies Record<string, readonly [number, number]>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numberIn(value: unknown, [lowest, highest]: readonly [number, number]) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value).trim().replace(",", ".");
  const number = Number(text);
  return text && Number.isFinite(number) && number >= lowest && number <= highest
    ? Math.round(number * 1000) / 1000
    : null;
}

function stepsOf(value: unknown) {
  return Array.isArray(value) ? value.slice(0, MAX_PROCESS_STEPS).map(record) : [];
}

/** Reads the saved value, or the text from a form. Steps without any numbers are left out. */
export function readBrewProcess(value: unknown): BrewProcess {
  let saved = value;
  if (typeof value === "string") {
    try {
      saved = JSON.parse(value);
    } catch {
      saved = null;
    }
  }
  const process = record(saved);
  return {
    mash_steps: stepsOf(process.mash_steps).map((step) => ({
      name: typeof step.name === "string" ? step.name.trim().slice(0, 80) : "",
      temperature: numberIn(step.temperature, PROCESS_LIMITS.mashTemperature),
      minutes: numberIn(step.minutes, PROCESS_LIMITS.mashMinutes),
    })).filter((step) => step.temperature !== null || step.minutes !== null),
    mash_water: numberIn(process.mash_water, PROCESS_LIMITS.water),
    mash_ph: numberIn(process.mash_ph, PROCESS_LIMITS.ph),
    sparge_water: numberIn(process.sparge_water, PROCESS_LIMITS.water),
    sparge_temperature: numberIn(process.sparge_temperature, PROCESS_LIMITS.spargeTemperature),
    efficiency: numberIn(process.efficiency, PROCESS_LIMITS.efficiency),
    fermentation_steps: stepsOf(process.fermentation_steps).map((step) => ({
      temperature: numberIn(step.temperature, PROCESS_LIMITS.fermentationTemperature),
      days: numberIn(step.days, PROCESS_LIMITS.days),
    })).filter((step) => step.temperature !== null || step.days !== null),
    attenuation: numberIn(process.attenuation, PROCESS_LIMITS.attenuation),
    carbonation: numberIn(process.carbonation, PROCESS_LIMITS.carbonation),
  };
}

/** What to save, or null when nothing is filled in. */
export function brewProcessValue(value: unknown): BrewProcess | null {
  const process = readBrewProcess(value);
  return Object.values(process).some((field) => (Array.isArray(field) ? field.length > 0 : field !== null)) ? process : null;
}

/** The same process for another volume. Only the water follows it. */
export function scaleBrewProcess(value: unknown, factor: number) {
  const process = brewProcessValue(value);
  if (!process) return null;
  const scaled = (liters: number | null) => (liters === null ? null : Math.round(liters * factor * 1000) / 1000);
  return { ...process, mash_water: scaled(process.mash_water), sparge_water: scaled(process.sparge_water) };
}

type Translate = (key: string) => string;

const join = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(" · ");

function daysText(days: number, t: Translate) {
  return days === 1 ? t("1 day") : t("{count} days").replace("{count}", String(days));
}

function mashStepText(step: MashStep, system: UnitSystem) {
  return join(step.temperature !== null && temperatureText(step.temperature, system), step.minutes !== null && `${step.minutes} min`);
}

function spargeText(process: BrewProcess, system: UnitSystem) {
  return join(
    formatQuantity("volume", process.sparge_water, system),
    process.sparge_temperature !== null && temperatureText(process.sparge_temperature, system)
  );
}

/** The process as rows to show, in the order it happens. */
export function brewProcessGroups(value: unknown, system: UnitSystem, t: Translate): PrintGroup[] {
  const process = readBrewProcess(value);
  const row = (name: string, amount: string | null, detail = ""): PrintRow => ({ name, amount: amount ?? "", detail });
  const stepName = (title: string, index: number, count: number) => (count > 1 ? `${t(title)} ${index + 1}` : t(title));
  return [
    {
      title: t("Mash"),
      rows: [
        row(t("Mash water"), formatQuantity("volume", process.mash_water, system)),
        ...process.mash_steps.map((step, index, steps) =>
          row(stepName("Mash temperature", index, steps.length), mashStepText(step, system), step.name)),
        row(t("Mash pH"), process.mash_ph === null ? "" : String(process.mash_ph)),
        row(t("Sparge water"), spargeText(process, system)),
        row(t("Brewhouse efficiency"), process.efficiency === null ? "" : `${process.efficiency}%`),
      ].filter((item) => item.amount),
    },
    {
      title: t("Fermentation"),
      rows: [
        ...process.fermentation_steps.map((step, index, steps) => row(
          stepName("Fermentation temperature", index, steps.length),
          join(step.temperature !== null && temperatureText(step.temperature, system), step.days !== null && daysText(step.days, t))
        )),
        row(t("Attenuation"), process.attenuation === null ? "" : `${process.attenuation}%`),
        row(t("Carbonation"), process.carbonation === null ? "" : `${process.carbonation} vol CO₂`),
      ].filter((item) => item.amount),
    },
  ].filter((group) => group.rows.length > 0);
}

/** What the recipe says about one step of the brew day, such as "67 °C · 60 min" for the mash. */
export function brewStepTargets(value: unknown, stepId: string, system: UnitSystem, t: Translate): string[] {
  const process = readBrewProcess(value);
  const first = process.fermentation_steps.find((step) => step.temperature !== null)?.temperature ?? null;
  const targets: Record<string, (string | null)[]> = {
    "heat-strike": [formatQuantity("volume", process.mash_water, system)],
    mash: [
      ...process.mash_steps.map((step) => `${step.name ? `${step.name}: ` : ""}${mashStepText(step, system)}`),
      process.mash_ph === null ? null : `pH ${process.mash_ph}`,
    ],
    sparge: [spargeText(process, system)],
    chill: [first === null ? null : temperatureText(first, system)],
    pitch: [first === null ? null : `${t("Fermentation temperature")}: ${temperatureText(first, system)}`],
  };
  return (targets[stepId] ?? []).filter((text): text is string => Boolean(text));
}
