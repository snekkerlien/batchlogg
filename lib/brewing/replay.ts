import { resolveColdCrash } from "@/lib/brewing/coldCrash";
import {
  buildDryHopSchedule,
  isCalendarDate,
  parseAddedDryHops,
  parseDryHops,
} from "@/lib/brewing/dryHopSchedule";

export type ReplayReading = {
  sg: number;
  temperatureC: number | null;
  at: string;
  // Entered by a person, so it is a moment in the story and not only a point on the graph.
  manual: boolean;
};

export type ReplayTemperature = { temperatureC: number; at: string };

export type ReplayBatch = {
  type: string | null;
  status: string | null;
  startdato: string | null;
  created_at: string;
  og: number | null;
  fg: number | null;
  abv: number | null;
  volume_l: number | null;
  secondary_startdate: string | null;
  secondary_additions: string | null;
  secondary_notes: string | null;
  conditioning_startdate: string | null;
  conditioning_notes: string | null;
  dry_hops: unknown;
  dry_hop_startdate: string | null;
  dry_hops_added: unknown;
  cold_crash: unknown;
  split_at: string | null;
  split_parent_batch_id: string | null;
  packaged_at: string | null;
  finished_date: string | null;
  packaged_volume_l: number | null;
  packaging_method: string | null;
  finished_notes: string | null;
  tasting_notes: string | null;
  rating: number | null;
};

export type ReplayData = {
  batch: ReplayBatch;
  readings: ReplayReading[];
  temperatures: ReplayTemperature[];
  notes: { id: string; note: string | null; imageUrl: string | null; at: string }[];
  // Notes and tastings that people a vessel is shared with have added.
  shared: { id: string; tasting: boolean; text: string; at: string }[];
  conditioning: { id: string; type: string; notes: string | null; at: string }[];
  tastings: { id: string; notes: string | null; at: string }[];
};

export type ReplayMoment = {
  id: string;
  time: number;
  // False when only the day is known.
  timed: boolean;
} & (
  | { kind: "brew_day" | "cold_crash_done" | "split" | "split_from" }
  | { kind: "fermenting"; sg: number }
  | { kind: "gravity"; sg: number; temperatureC: number | null }
  | { kind: "note" | "tasting"; text: string }
  | { kind: "photo"; text: string; imageUrl: string }
  | { kind: "dry_hop"; hops: { name: string; amount: number | null }[] }
  | { kind: "secondary"; additions: string | null; text: string }
  | { kind: "conditioning"; text: string }
  | { kind: "conditioning_entry"; type: string; text: string }
  | { kind: "cold_crash"; temperatureC: number | null }
  | { kind: "packaged"; text: string }
);

export type ReplayPhase = "primary" | "secondary" | "conditioning" | "finished" | "split";

const DAY_MS = 24 * 60 * 60 * 1000;
// Smaller drops can be noise from a floating hydrometer.
const FERMENTING_DROP = 0.003;

const FINISHED = ["finished", "avsluttet", "ferdig"];

export function isFinishedStatus(status: string | null) {
  return FINISHED.includes(String(status ?? "").toLowerCase());
}

/** A date without a time is that calendar day where the viewer is: midnight for the start, else noon. */
function toTime(value: string | null | undefined, hour = 12) {
  if (!value) return null;
  const time = isCalendarDate(value)
    ? new Date(`${value}T${String(hour).padStart(2, "0")}:00:00`).getTime()
    : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function sameDay(left: number, right: number) {
  return new Date(left).toDateString() === new Date(right).toDateString();
}

/** The moments of a batch in order, from the brew day until it was finished, split, or now. */
export function buildReplay(data: ReplayData, now = Date.now()) {
  const { batch } = data;
  const start = toTime(batch.startdato, 0) ?? toTime(batch.created_at) ?? now;
  const finishedAt = toTime(batch.finished_date) ?? toTime(batch.packaged_at);
  const splitAt = toTime(batch.split_at);
  const isFinished = isFinishedStatus(batch.status) && finishedAt !== null;
  const isSplit = String(batch.status ?? "").toLowerCase() === "split";
  const closedAt = isFinished ? finishedAt : isSplit ? splitAt : null;

  const moments: ReplayMoment[] = [{ id: "brew-day", kind: "brew_day", time: start, timed: false }];
  // Something saved with an earlier date than the start, such as the first reading, belongs to the start.
  const add = (time: number | null, moment: { id: string; timed?: boolean } & Record<string, unknown>) => {
    if (time === null || time > now) return;
    moments.push({ timed: false, ...moment, time: Math.max(time, start) } as ReplayMoment);
  };
  // Planned days are only part of the story if the batch had not been closed by then.
  const planned = (time: number | null) => (time !== null && closedAt !== null && time > closedAt ? null : time);

  let previousSg = batch.og;
  let fermenting = false;
  data.readings.forEach((reading, index) => {
    const time = Date.parse(reading.at);
    if (reading.manual) {
      // The first reading repeats the original gravity, which the brew day already shows.
      const repeatsOg = reading.sg === batch.og && (time <= start || sameDay(time, start));
      if (!repeatsOg) {
        add(time, {
          id: `gravity-${index}`, kind: "gravity", timed: true, sg: reading.sg, temperatureC: reading.temperatureC,
        });
      }
      if (previousSg !== null && previousSg - reading.sg >= FERMENTING_DROP) fermenting = true;
    } else if (!fermenting && previousSg !== null && previousSg - reading.sg >= FERMENTING_DROP) {
      fermenting = true;
      add(time, { id: "fermenting", kind: "fermenting", timed: true, sg: reading.sg });
    }
    previousSg ??= reading.sg;
  });

  for (const note of data.notes) {
    const text = note.note?.trim() ?? "";
    if (note.imageUrl) {
      add(Date.parse(note.at), { id: `note-${note.id}`, kind: "photo", timed: true, text, imageUrl: note.imageUrl });
    } else if (text) {
      add(Date.parse(note.at), { id: `note-${note.id}`, kind: "note", timed: true, text });
    }
  }
  for (const note of data.shared) {
    add(Date.parse(note.at), {
      id: `shared-${note.id}`, kind: note.tasting ? "tasting" : "note", timed: true, text: note.text,
    });
  }
  for (const tasting of data.tastings) {
    add(toTime(tasting.at), { id: `tasting-${tasting.id}`, kind: "tasting", text: tasting.notes?.trim() ?? "" });
  }

  const hops = parseDryHops(batch.type, batch.dry_hops);
  const added = parseAddedDryHops(batch.dry_hops_added);
  const hopStart = batch.dry_hop_startdate?.slice(0, 10);
  if (isCalendarDate(hopStart)) {
    for (const day of buildDryHopSchedule(hops, hopStart).days) {
      // In a finished batch the hops went in on the planned day, also when nobody checked them off.
      const used = day.hops.filter((hop) => isFinished || Object.hasOwn(added, hop.key));
      if (used.length) {
        add(planned(toTime(day.date)), {
          id: `dry-hop-${day.date}`, kind: "dry_hop", hops: used.map(({ name, amount }) => ({ name, amount })),
        });
      }
    }
  } else {
    // Checked off without a plan, so the time it was checked off is the best there is.
    for (const hop of hops) {
      if (!Object.hasOwn(added, hop.key)) continue;
      add(toTime(added[hop.key]), {
        id: `dry-hop-${hop.key}`, kind: "dry_hop", hops: [{ name: hop.name, amount: hop.amount }],
      });
    }
  }
  const crash = resolveColdCrash(batch);
  if (crash) {
    add(planned(toTime(crash.startDate)), { id: "cold-crash", kind: "cold_crash", temperatureC: crash.temperature });
    if (crash.doneDate) add(toTime(crash.doneDate), { id: "cold-crash-done", kind: "cold_crash_done" });
  }

  add(toTime(batch.secondary_startdate), {
    id: "secondary", kind: "secondary", additions: batch.secondary_additions, text: batch.secondary_notes?.trim() ?? "",
  });
  add(toTime(batch.conditioning_startdate), {
    id: "conditioning", kind: "conditioning", text: batch.conditioning_notes?.trim() ?? "",
  });
  for (const entry of data.conditioning) {
    add(Date.parse(entry.at), {
      id: `entry-${entry.id}`, kind: "conditioning_entry", timed: true, type: entry.type, text: entry.notes?.trim() ?? "",
    });
  }
  if (batch.split_parent_batch_id) {
    add(toTime(batch.created_at), { id: "split-from", kind: "split_from" });
  }
  if (isSplit) add(splitAt, { id: "split", kind: "split" });
  if (isFinished) {
    add(finishedAt, {
      id: "packaged", kind: "packaged",
      text: [batch.tasting_notes, batch.finished_notes].map((text) => text?.trim()).filter(Boolean).join("\n\n"),
    });
  }

  // The brew day comes first and, on the same time, the end of the batch comes last.
  const rank = (moment: ReplayMoment) =>
    moment.kind === "brew_day" ? 0 : moment.kind === "packaged" || moment.kind === "split" ? 2 : 1;
  moments.sort((left, right) => left.time - right.time || rank(left) - rank(right));
  // Tastings and notes can come long after a batch was finished.
  const lastMoment = moments[moments.length - 1].time;
  const end = Math.max(closedAt === null ? now : Math.max(closedAt, lastMoment), start + 60_000);
  return { start, end, moments, isFinished };
}

/** The points of the gravity and temperature lines. */
export function replayLines(data: ReplayData, start: number) {
  const readings = data.readings.map((reading) => ({ time: Date.parse(reading.at), value: reading.sg }));
  // Many batches have the original gravity without a reading for it.
  const gravity = data.batch.og !== null && (!readings.length || readings[0].time > start + DAY_MS / 2)
    ? [{ time: start, value: data.batch.og }, ...readings]
    : readings;
  const fromReadings = data.readings.flatMap((reading) =>
    reading.temperatureC === null ? [] : [{ time: Date.parse(reading.at), value: reading.temperatureC }]);
  const separate = data.temperatures.map((row) => ({ time: Date.parse(row.at), value: row.temperatureC }));
  // Two devices would make the line jump between them, so the one with the most is shown.
  return { gravity, temperature: separate.length > fromReadings.length ? separate : fromReadings };
}

export function phaseAt(batch: ReplayBatch, time: number): ReplayPhase {
  const reached = (value: string | null) => {
    const at = toTime(value);
    return at !== null && time >= at;
  };
  if (isFinishedStatus(batch.status) && reached(batch.finished_date ?? batch.packaged_at)) return "finished";
  if (String(batch.status ?? "").toLowerCase() === "split" && reached(batch.split_at)) return "split";
  if (reached(batch.conditioning_startdate)) return "conditioning";
  return reached(batch.secondary_startdate) ? "secondary" : "primary";
}

export type ReplayPacing = {
  // In seconds of playback.
  duration: number;
  // Where each moment starts, in the same order as the moments.
  starts: number[];
  timeAt: (seconds: number) => number;
};

const MAX_TRAVEL_SECONDS = 22;
const MAX_STOP_SECONDS = 38;

/**
 * Time stands still for a moment, longer when there is something to read. Between moments it moves on, and
 * long quiet stretches go faster than short ones. A batch takes up to a minute, and less when little
 * has happened yet.
 */
export function buildPacing({ start, end, moments }: { start: number; end: number; moments: ReplayMoment[] }): ReplayPacing {
  let stops: number[] = moments.map((moment) =>
    ("text" in moment && moment.text) || moment.kind === "photo" ? 2.6 : 1.5);
  const stopTotal = stops.reduce((sum, seconds) => sum + seconds, 0);
  if (stopTotal > MAX_STOP_SECONDS) stops = stops.map((seconds) => (seconds * MAX_STOP_SECONDS) / stopTotal);
  const travel = Math.min(MAX_TRAVEL_SECONDS, 8 + (end - start) / DAY_MS / 2);

  const times = [...moments.map((moment) => moment.time), end];
  const weights = moments.map((_, index) => Math.sqrt(Math.max(0, times[index + 1] - times[index])));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  const starts: number[] = [];
  let seconds = 0;
  for (const index of moments.keys()) {
    starts.push(seconds);
    seconds += stops[index] + (weights[index] / totalWeight) * travel;
  }
  const duration = seconds;

  return {
    duration,
    starts,
    timeAt(at) {
      if (at >= duration) return end;
      const index = indexAt(starts, at);
      const gapStart = starts[index] + stops[index];
      const gap = (starts[index + 1] ?? duration) - gapStart;
      const progress = gap > 0 ? Math.min(1, Math.max(0, (at - gapStart) / gap)) : 0;
      return times[index] + (times[index + 1] - times[index]) * progress;
    },
  };
}

/** The last index whose value is not after `value`; -1 when all are. The values must be sorted. */
export function lastIndexAt(values: number[], value: number) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle] <= value) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The moment that is playing. There is always one, because the brew day starts at 0. */
export function indexAt(starts: number[], seconds: number) {
  return Math.max(0, lastIndexAt(starts, seconds));
}

/** Evenly spread rows for a graph that cannot show more, always with the first and last. */
export function thinRows<Row>(rows: Row[], limit: number, keep: (row: Row) => boolean = () => false) {
  if (rows.length <= limit) return rows;
  const step = (rows.length - 1) / (limit - 1);
  const chosen = new Set(Array.from({ length: limit }, (_, index) => Math.round(index * step)));
  return rows.filter((row, index) => chosen.has(index) || keep(row));
}
