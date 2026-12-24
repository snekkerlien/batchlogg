import {
  addDays,
  buildDryHopSchedule,
  isCalendarDate,
  parseDryHops,
} from "@/lib/brewing/dryHopSchedule";

export const DEFAULT_COLD_CRASH_DAYS = 2;
export const MAX_COLD_CRASH_DAYS = 60;
export const MIN_COLD_CRASH_TEMPERATURE = -5;
export const MAX_COLD_CRASH_TEMPERATURE = 20;

export type ColdCrashPlan = {
  // Null when the cold crash follows the dry hops and starts the day they are done.
  startDate: string | null;
  days: number;
  // In °C.
  temperature: number | null;
  // The day it was marked done.
  doneDate: string | null;
};

export type ColdCrashBatch = {
  type?: string | null;
  dry_hops?: unknown;
  dry_hop_startdate?: string | null;
  cold_crash?: unknown;
};

export type ColdCrashCalendarBatch = ColdCrashBatch & {
  id: string;
  name: string | null;
  finished_date: string | null;
  aktivt_kar: string | null;
};

export type ColdCrashCalendarEntry = {
  id: string;
  batch_id: string;
  batch_name: string;
  kar_id: string | null;
  date: string;
  kind: "start" | "done";
  temperature: number | null;
  // True when the cold crash has been marked done.
  completed: boolean;
};

function isValidDays(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= MAX_COLD_CRASH_DAYS;
}

function isValidTemperature(value: unknown): value is number {
  return (
    typeof value === "number" &&
    value >= MIN_COLD_CRASH_TEMPERATURE &&
    value <= MAX_COLD_CRASH_TEMPERATURE
  );
}

// Returns what is wrong with a plan sent by the user, or null when it can be saved.
export function coldCrashPlanError(plan: {
  startDate: unknown;
  days: unknown;
  temperature: unknown;
}) {
  if (plan.startDate !== null && !isCalendarDate(plan.startDate)) return "Choose a valid start date.";
  if (!isValidDays(plan.days)) return "A cold crash must last from 1 to 60 days.";
  if (plan.temperature !== null && !isValidTemperature(plan.temperature)) {
    return "The cold crash temperature must be between -5 and 20 °C.";
  }
  return null;
}

export function parseColdCrash(value: unknown): ColdCrashPlan | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { startDate, days, temperature, doneDate } = value as Record<string, unknown>;
  return {
    startDate: isCalendarDate(startDate) ? startDate : null,
    days: isValidDays(days) ? days : DEFAULT_COLD_CRASH_DAYS,
    temperature: isValidTemperature(temperature) ? temperature : null,
    doneDate: isCalendarDate(doneDate) ? doneDate : null,
  };
}

// The day the dry hops are done. Null without a start date or a known contact time.
export function dryHopEndDate(batch: ColdCrashBatch) {
  const startDate = batch.dry_hop_startdate?.slice(0, 10);
  if (!isCalendarDate(startDate)) return null;
  return buildDryHopSchedule(parseDryHops(batch.type, batch.dry_hops), startDate).endDate;
}

// The saved plan with its dates worked out. They are null while the dry hops have no dates.
export function resolveColdCrash(batch: ColdCrashBatch) {
  const plan = parseColdCrash(batch.cold_crash);
  if (!plan) return null;
  const planned = plan.startDate ?? dryHopEndDate(batch);
  const { doneDate } = plan;
  return {
    ...plan,
    followsDryHops: plan.startDate === null,
    // It may be done earlier than planned.
    startDate: doneDate && (!planned || planned > doneDate) ? doneDate : planned,
    endDate: doneDate ?? (planned ? addDays(planned, plan.days) : null),
  };
}

export function coldCrashCalendarEntries(batch: ColdCrashCalendarBatch): ColdCrashCalendarEntry[] {
  const crash = resolveColdCrash(batch);
  if (!crash?.startDate || !crash.endDate) return [];
  const base = {
    batch_id: batch.id,
    batch_name: batch.name || "Batch",
    kar_id: batch.aktivt_kar,
    temperature: crash.temperature,
    completed: crash.doneDate !== null,
  };
  const entries: ColdCrashCalendarEntry[] = [
    { ...base, id: `${batch.id}:start`, date: crash.startDate, kind: "start" },
    { ...base, id: `${batch.id}:done`, date: crash.endDate, kind: "done" },
  ];
  // Nothing is left to do once the batch is finished.
  const finished = batch.finished_date?.slice(0, 10);
  return finished ? entries.filter((entry) => entry.date <= finished) : entries;
}
