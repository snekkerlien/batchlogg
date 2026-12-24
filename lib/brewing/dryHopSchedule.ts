const DAY_MS = 24 * 60 * 60 * 1000;
// Longer values are not days. BeerXML files, for example, give the contact time in minutes.
const MAX_CONTACT_DAYS = 365;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type ScheduledDryHop = {
  // Identifies the addition when it is checked off. Changing the amount keeps it checked.
  key: string;
  name: string;
  amount: number | null;
  contactDays: number | null;
};

export type DryHopDay = {
  // Days after the first addition.
  offset: number;
  date: string;
  hops: ScheduledDryHop[];
};

export type DryHopSchedule = {
  days: DryHopDay[];
  // When every addition has had its contact time. Null when no contact time is known.
  endDate: string | null;
};

export type DryHopCalendarBatch = {
  id: string;
  name: string | null;
  type: string | null;
  dry_hops: unknown;
  dry_hop_startdate: string | null;
  dry_hops_added?: unknown;
  finished_date: string | null;
  aktivt_kar: string | null;
};

export type DryHopCalendarEntry = {
  id: string;
  batch_id: string;
  batch_name: string;
  kar_id: string | null;
  date: string;
  kind: "add" | "done";
  hops: { name: string; amount: number | null }[];
  // True when every hop for the day has been checked off.
  added: boolean;
};

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function positiveNumber(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = Number(String(value).trim().replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseDryHops(type: string | null | undefined, value: unknown): ScheduledDryHop[] {
  if (type !== "Beer" || !Array.isArray(value)) return [];
  const seen = new Map<string, number>();
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const { name, amount, contact } = row as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim()) return [];
    const days = positiveNumber(contact);
    const contactDays = days !== null && days <= MAX_CONTACT_DAYS ? days : null;
    const base = `${name.trim().toLowerCase()}|${contactDays ?? ""}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return [{
      key: `${base}|${count}`,
      name: name.trim(),
      amount: positiveNumber(amount),
      contactDays,
    }];
  });
}

export function parseAddedDryHops(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  );
}

// Contact times count back from the same end day, so the hops with the longest contact time go in
// first. Hops without a contact time go in on the start day.
export function buildDryHopSchedule(hops: ScheduledDryHop[], startDate: string): DryHopSchedule {
  const longest = Math.max(0, ...hops.map((hop) => hop.contactDays ?? 0));
  const byOffset = new Map<number, ScheduledDryHop[]>();
  for (const hop of hops) {
    const offset = hop.contactDays === null ? 0 : Math.round(longest - hop.contactDays);
    byOffset.set(offset, [...(byOffset.get(offset) ?? []), hop]);
  }
  return {
    days: [...byOffset]
      .sort(([left], [right]) => left - right)
      .map(([offset, dayHops]) => ({ offset, date: addDays(startDate, offset), hops: dayHops })),
    endDate: longest > 0 ? addDays(startDate, Math.round(longest)) : null,
  };
}

export function dryHopCalendarEntries(batch: DryHopCalendarBatch): DryHopCalendarEntry[] {
  const startDate = batch.dry_hop_startdate?.slice(0, 10);
  const hops = parseDryHops(batch.type, batch.dry_hops);
  if (!isCalendarDate(startDate) || hops.length === 0) return [];

  const { days, endDate } = buildDryHopSchedule(hops, startDate);
  const added = parseAddedDryHops(batch.dry_hops_added);
  const base = { batch_id: batch.id, batch_name: batch.name || "Batch", kar_id: batch.aktivt_kar };
  const entries: DryHopCalendarEntry[] = days.map((day) => ({
    ...base,
    id: `${batch.id}:${day.date}:add`,
    date: day.date,
    kind: "add",
    hops: day.hops.map(({ name, amount }) => ({ name, amount })),
    added: day.hops.every((hop) => Object.hasOwn(added, hop.key)),
  }));
  if (endDate) {
    entries.push({ ...base, id: `${batch.id}:${endDate}:done`, date: endDate, kind: "done", hops: [], added: false });
  }
  // Nothing is left to do once the batch is finished.
  const finished = batch.finished_date?.slice(0, 10);
  return finished ? entries.filter((entry) => entry.date <= finished) : entries;
}
