"use client";

import PageLoading from "@/app/components/PageLoading";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import PageGuide from "@/app/components/PageGuide";
import DatePickerInput from "@/app/components/DatePickerInput";
import PremiumFeaturePrompt from "@/app/components/PremiumFeaturePrompt";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { useUnits } from "@/app/components/Units";
import type { ColdCrashCalendarEntry } from "@/lib/brewing/coldCrash";
import type { DryHopCalendarEntry } from "@/lib/brewing/dryHopSchedule";
import { tastingHref } from "@/lib/brewing/tastings";
import type { PlannedBrewCalendarEntry } from "@/lib/calendar/plannedBrews";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatMetricText, formatQuantity } from "@/lib/units";

type CalendarBatch = {
  id: string;
  name: string | null;
  startdato: string;
  finished_date: string | null;
  status: string;
  aktivt_kar: string | null;
};

type CalendarReminder = {
  id: string;
  batch_id: string;
  type: "manual" | "sg_check";
  message: string;
  remind_at: string;
  batch_name: string;
  kar_id: string | null;
  tasting: boolean;
};

type CustomCalendarEvent = {
  id: string;
  event_date: string;
  title: string;
  description: string | null;
};

type CalendarEvent = {
  id: string;
  date: string;
  title: string;
  kind: "start" | "finish" | "reminder" | "dryhop" | "coldcrash" | "planned" | "custom";
  href?: string;
  customEventId?: string;
  detail?: string;
  timestamp?: string;
};

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function shiftDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function mondayOfWeek(date: Date) {
  return shiftDays(date, -((date.getDay() + 6) % 7));
}

function monthGridRange(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = shiftDays(firstDay, -firstDay.getDay());
  const afterLastDay = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const gridEnd = shiftDays(afterLastDay, (7 - afterLastDay.getDay()) % 7);
  return { from: dateKey(gridStart), to: dateKey(gridEnd) };
}

function reminderDateKey(value: string) {
  return dateKey(new Date(value));
}

export default function CalendarPage() {
  const router = useRouter();
  const { t, language, locale } = useTranslation();
  const { system } = useUnits();
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [batches, setBatches] = useState<CalendarBatch[]>([]);
  const [reminders, setReminders] = useState<CalendarReminder[]>([]);
  const [dryHops, setDryHops] = useState<DryHopCalendarEntry[]>([]);
  const [coldCrashes, setColdCrashes] = useState<ColdCrashCalendarEntry[]>([]);
  const [plannedBrews, setPlannedBrews] = useState<PlannedBrewCalendarEntry[]>([]);
  const [customEvents, setCustomEvents] = useState<CustomCalendarEvent[]>([]);
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);
  const [viewOverride, setViewOverride] = useState<"agenda" | "month" | null>(null);
  const [agendaStart, setAgendaStart] = useState(() => dateKey(mondayOfWeek(new Date())));
  const [retry, setRetry] = useState(0);
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(() => dateKey(new Date()));
  const [eventDescription, setEventDescription] = useState("");
  const [eventError, setEventError] = useState("");
  const [eventStatus, setEventStatus] = useState("");
  const [savingEvent, setSavingEvent] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<CustomCalendarEvent | null>(null);
  const today = dateKey(new Date());
  const view = isPremium
    ? viewOverride ?? (isNarrow ? "agenda" : "month")
    : "agenda";
  const agendaBase = isPremium ? agendaStart : today;
  const agendaDays = useMemo(() => {
    const start = new Date(`${agendaBase}T12:00:00`);
    return Array.from({ length: 7 }, (_, index) => shiftDays(start, index));
  }, [agendaBase]);
  const { from, to } = view === "agenda"
    ? { from: agendaBase, to: dateKey(shiftDays(agendaDays[0], 7)) }
    : monthGridRange(month);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const update = () => setIsNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const loadCalendar = useCallback(async (signal: AbortSignal) => {
    const {
      data: { session },
      error: sessionError,
    } = await supabaseBrowser.auth.getSession();
    if (signal.aborted) return;
    if (sessionError) throw sessionError;
    if (!session) {
      router.replace("/auth/login");
      return;
    }

    // Include adjacent UTC dates so reminders near local midnight are not missed.
    const fetchFrom = dateKey(shiftDays(new Date(`${from}T12:00:00`), -1));
    const fetchTo = dateKey(shiftDays(new Date(`${to}T12:00:00`), 1));
    const response = await fetch(
      `/api/calendar?from=${encodeURIComponent(fetchFrom)}&to=${encodeURIComponent(fetchTo)}`,
      { cache: "no-store", credentials: "include", signal }
    );
    const result: {
      batches?: CalendarBatch[];
      reminders?: CalendarReminder[];
      customEvents?: CustomCalendarEvent[];
      dryHops?: DryHopCalendarEntry[];
      coldCrashes?: ColdCrashCalendarEntry[];
      plannedBrews?: PlannedBrewCalendarEntry[];
      error?: string;
      isPremium?: boolean;
    } = await response.json();
    if (signal.aborted) return;
    if (!response.ok) throw new Error(result.error || t("Could not load calendar"));
    if (typeof result.isPremium !== "boolean") {
      throw new Error(t("Calendar response did not include the account plan"));
    }
    setIsPremium(result.isPremium);
    setBatches(result.batches ?? []);
    setReminders(result.reminders ?? []);
    setCustomEvents(result.customEvents ?? []);
    setDryHops(result.dryHops ?? []);
    setColdCrashes(result.coldCrashes ?? []);
    setPlannedBrews(result.plannedBrews ?? []);
  }, [from, to, router, t]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    loadCalendar(controller.signal)
      .catch((loadError) => {
        if (controller.signal.aborted) return;
        console.error("Could not load brewing calendar", loadError);
        setError(t("Calendar events could not be loaded. Please try again."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [loadCalendar, retry, t]);

  const days = useMemo(() => {
    const first = new Date(`${from}T12:00:00`);
    const last = new Date(`${to}T12:00:00`);
    const result: Date[] = [];
    for (let day = first; day < last; day = shiftDays(day, 1)) result.push(day);
    return result;
  }, [from, to]);

  const events = useMemo<CalendarEvent[]>(() => {
    const batchEvents = batches.flatMap((batch) => {
      const href = batch.aktivt_kar ? `/kar/${batch.aktivt_kar}` : "/batch-history";
      const name = batch.name || "Untitled batch";
      const result: CalendarEvent[] = [];
      if (batch.startdato >= from && batch.startdato < to) {
        result.push({
          id: `${batch.id}:start`,
          date: batch.startdato.slice(0, 10),
          title: `${name} ${t("started")}`,
          kind: "start",
          href,
        });
      }
      if (batch.finished_date && batch.finished_date >= from && batch.finished_date < to) {
        result.push({
          id: `${batch.id}:finish`,
          date: batch.finished_date.slice(0, 10),
          title: `${name} ${t("finished")}`,
          kind: "finish",
          href,
        });
      }
      return result;
    });

    const reminderEvents = reminders.map((reminder) => ({
      id: `reminder:${reminder.id}`,
      date: reminderDateKey(reminder.remind_at),
      title: reminder.message,
      kind: "reminder" as const,
      href: reminder.tasting
        ? tastingHref(reminder.batch_id)
        : reminder.kar_id
        ? `/kar/${reminder.kar_id}#batch-reminders-content`
        : `/batch-history?batchId=${encodeURIComponent(reminder.batch_id)}`,
      detail: `${reminder.batch_name} · ${new Date(reminder.remind_at).toLocaleTimeString(locale, {
        hour: "numeric",
        minute: "2-digit",
      })}`,
      timestamp: reminder.remind_at,
    }));
    const dryHopEvents: CalendarEvent[] = dryHops.map((entry) => ({
      id: `dryhop:${entry.id}`,
      date: entry.date,
      title: `${entry.batch_name}: ${entry.kind === "done" ? t("Dry hopping done") : entry.added ? `✓ ${t("Dry hops added")}` : t("Add dry hops")}`,
      kind: "dryhop" as const,
      href: entry.kar_id ? `/kar/${entry.kar_id}#dry-hopping` : "/batch-history",
      detail: entry.hops
        .map((hop) => [hop.name, formatQuantity("g", hop.amount, system, 0)].filter(Boolean).join(" "))
        .join(", ") || undefined,
    }));
    const coldCrashEvents: CalendarEvent[] = coldCrashes.map((entry) => ({
      id: `coldcrash:${entry.id}`,
      date: entry.date,
      title: `${entry.batch_name}: ${entry.completed ? "✓ " : ""}${entry.kind === "done" ? t("Cold crash done") : entry.completed ? t("Cold crash started") : t("Start cold crash")}`,
      kind: "coldcrash" as const,
      href: entry.kar_id ? `/kar/${entry.kar_id}#cold-crash` : "/batch-history",
      detail: [
        entry.temperature === null ? "" : formatMetricText(`${entry.temperature} °C`, system),
        entry.kind === "start" && !entry.completed ? t("Check that the gravity is stable first.") : "",
      ].filter(Boolean).join(" · ") || undefined,
    }));
    const plannedEvents: CalendarEvent[] = plannedBrews.map((entry) => ({
      id: `planned:${entry.id}`,
      date: entry.date,
      title: `${t("Brew")}: ${entry.name || t("Unnamed recipe")}`,
      kind: "planned" as const,
      href: "/my-recipes",
      detail: formatQuantity("volume", entry.volume, system) ?? undefined,
    }));
    const userEvents: CalendarEvent[] = customEvents.map((event) => ({
      id: `custom:${event.id}`,
      customEventId: event.id,
      date: event.event_date,
      title: event.title,
      kind: "custom" as const,
      detail: event.description ?? undefined,
    }));
    return [...batchEvents, ...reminderEvents, ...dryHopEvents, ...coldCrashEvents, ...plannedEvents, ...userEvents]
      .filter(event => event.date >= from && event.date < to)
      .sort((left, right) => left.date.localeCompare(right.date) ||
        (left.timestamp ?? "").localeCompare(right.timestamp ?? "") ||
        left.title.localeCompare(right.title));
  }, [batches, reminders, dryHops, coldCrashes, plannedBrews, customEvents, from, to, system, t, language]);

  const eventsByDate = useMemo(() => {
    const grouped = new Map<string, CalendarEvent[]>();
    for (const event of events) grouped.set(event.date, [...(grouped.get(event.date) ?? []), event]);
    return grouped;
  }, [events]);

  const selectedEvents = eventsByDate.get(selectedDate) ?? [];
  const lastFreeEventDate = dateKey(
    shiftDays(new Date(`${today}T12:00:00`), 6)
  );
  function changeMonth(offset: number) {
    const nextMonth = new Date(month.getFullYear(), month.getMonth() + offset, 1);
    setMonth(nextMonth);
    setSelectedDate(dateKey(nextMonth));
  }

  function changePeriod(offset: number) {
    if (view === "month") changeMonth(offset);
    else setAgendaStart(dateKey(shiftDays(new Date(`${agendaStart}T12:00:00`), offset * 7)));
  }

  function openEventEditor(event?: CustomCalendarEvent) {
    setEditingEventId(event?.id ?? null);
    setEventTitle(event?.title ?? "");
    setEventDate(
      event?.event_date ??
        (view === "month" ? selectedDate : agendaBase)
    );
    setEventDescription(event?.description ?? "");
    setEventError("");
    setEventStatus("");
    setEventFormOpen(true);
  }

  async function saveCalendarEvent(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    setSavingEvent(true);
    setEventError("");
    setEventStatus("");
    try {
      const response = await fetch("/api/calendar/events", {
        method: editingEventId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...(editingEventId ? { id: editingEventId } : {}),
          eventDate,
          title: eventTitle,
          description: eventDescription,
        }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error || t("Calendar event could not be saved. Please try again."));
      }
      setEventFormOpen(false);
      setEventStatus(t("Event saved."));
      setRetry((value) => value + 1);
    } catch (saveError) {
      console.error("Could not save calendar event", saveError);
      setEventError(
        saveError instanceof Error
          ? saveError.message
          : t("Calendar event could not be saved. Please try again.")
      );
    } finally {
      setSavingEvent(false);
    }
  }

  async function deleteCalendarEvent() {
    if (!eventToDelete) return false;
    setEventError("");
    setEventStatus("");
    try {
      const response = await fetch(
        `/api/calendar/events?id=${encodeURIComponent(eventToDelete.id)}`,
        { method: "DELETE", credentials: "include" }
      );
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error || t("Calendar event could not be deleted. Please try again."));
      }
      setEventToDelete(null);
      setEventStatus(t("Event deleted."));
      setRetry((value) => value + 1);
      return true;
    } catch (deleteError) {
      console.error("Could not delete calendar event", deleteError);
      setEventError(
        deleteError instanceof Error
          ? deleteError.message
          : t("Calendar event could not be deleted. Please try again.")
      );
      setEventToDelete(null);
      return false;
    }
  }

  const eventEditor = eventFormOpen && (
    <form
      onSubmit={saveCalendarEvent}
      className="mt-4 max-w-2xl space-y-4 rounded-xl border border-white/15 bg-white/5 p-4 sm:p-6"
    >
      <h2 className="text-lg font-semibold text-green-200">
        {editingEventId ? t("Edit event") : t("Add event")}
      </h2>
      <div>
        <label htmlFor="calendar-event-title" className="mb-1 block text-sm font-medium">
          {t("Event title")}
        </label>
        <input
          id="calendar-event-title"
          required
          maxLength={120}
          value={eventTitle}
          onChange={(inputEvent) => setEventTitle(inputEvent.target.value)}
          className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
        />
      </div>
      <div>
        <label htmlFor="calendar-event-date" className="mb-1 block text-sm font-medium">
          {t("Date")}
        </label>
        <DatePickerInput
          id="calendar-event-date"
          type="date"
          required
          min={isPremium === false ? today : undefined}
          max={isPremium === false ? lastFreeEventDate : undefined}
          value={eventDate}
          onValueChange={setEventDate}
          className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
        />
      </div>
      <div>
        <label htmlFor="calendar-event-description" className="mb-1 block text-sm font-medium">
          {t("Details (optional)")}
        </label>
        <textarea
          id="calendar-event-description"
          maxLength={1000}
          rows={3}
          value={eventDescription}
          onChange={(inputEvent) => setEventDescription(inputEvent.target.value)}
          className="w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2"
        />
      </div>
      {eventError && <p role="alert" className="text-sm text-red-200">{eventError}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setEventFormOpen(false);
            setEventError("");
          }}
          className="min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10"
        >
          {t("Cancel")}
        </button>
        <button
          type="submit"
          disabled={savingEvent}
          className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-60"
        >
          {savingEvent ? t("Saving…") : t("Save event")}
        </button>
      </div>
    </form>
  );

  return (
    <main className="min-h-screen px-2 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-6xl rounded-xl border border-white/10 bg-black/60 p-2 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20">
          <BackButton />
        </div>
        <div className="absolute right-4 top-3 z-20">
          <MenuOverlay current="calendar" />
        </div>
        <PageHeading
          title={t("Brew calendar")}
          subtitle={t("See batch milestones and scheduled reminders in one place.")}
        />
        <PageGuide
          buttonLabel={t("Calendar guide")}
          eyebrow={t("Plan your brewing schedule")}
          title={t("Your batches and reminders, by date.")}
          description={t("Use the calendar to see when batches started or finished and when you planned a reminder.")}
          sectionHeading={t("Using the calendar")}
          sections={[
            {
              title: t("Choose a view"),
              description: t("Free accounts can review the upcoming seven days in an agenda. Premium also includes a full monthly calendar."),
            },
            {
              title: t("Move through time"),
              description: t("Premium members can navigate across weeks and months, or choose Today to return to the current date."),
            },
            {
              title: t("Open an event"),
              description: t("Select a batch milestone or reminder to jump to its batch details. A tasting reminder opens the form for a new tasting note. Premium members can export the schedule as an .ics file."),
            },
          ]}
          illustration="calendar"
          footer={t("Reminders appear alongside batch milestones, so you can see what is coming up.")}
        />
        {isPremium && !loading && !error && (
          <div className="mb-5 text-center">
            <a
              href="/api/calendar/export"
              download="batchlogg-calendar.ics"
              className="text-sm font-semibold text-green-200 underline"
            >
              {t("Export calendar for external apps (.ics)")}
            </a>
          </div>
        )}

        <section aria-label={t("Calendar")} className="mt-8">
          {isPremium && (
            <>
              <div role="group" aria-label={t("Calendar view")} className="mb-4 flex flex-wrap justify-center gap-2">
                {(["agenda", "month"] as const).map(option => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={view === option}
                    onClick={() => setViewOverride(option)}
                    className={`min-h-11 rounded-lg border px-4 py-2 text-sm ${
                      view === option ? "border-green-400 bg-green-700" : "border-white/20 bg-white/5 hover:bg-white/10"
                    }`}
                  >
                    {option === "agenda" ? t("Agenda") : t("Month")}
                  </button>
                ))}
              </div>
              <div className="mb-4 flex flex-wrap items-center justify-center gap-3">
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => changePeriod(-1)}
                    aria-label={view === "agenda" ? t("Previous week") : t("Previous month")}
                    className="min-h-11 min-w-11 rounded-lg border border-white/20 bg-white/10 px-3 py-2 hover:bg-white/20"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const current = new Date();
                      setMonth(new Date(current.getFullYear(), current.getMonth(), 1));
                      setSelectedDate(dateKey(current));
                      setAgendaStart(dateKey(mondayOfWeek(current)));
                    }}
                    className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
                  >
                    {t("Today")}
                  </button>
                  <button
                    type="button"
                    onClick={() => changePeriod(1)}
                    aria-label={view === "agenda" ? t("Next week") : t("Next month")}
                    className="min-h-11 min-w-11 rounded-lg border border-white/20 bg-white/10 px-3 py-2 hover:bg-white/20"
                  >
                    →
                  </button>
                </div>
              </div>
            </>
          )}
          <h2 aria-live="polite" className="mb-4 w-full break-words text-center text-sm font-semibold text-green-300 sm:text-xl">
            {isPremium !== true
              ? t("Upcoming 7 days")
              : view === "agenda"
                ? `${agendaDays[0].toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" })} – ${agendaDays[6].toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" })}`
                : month.toLocaleDateString(locale, { month: "long", year: "numeric" })
            }
          </h2>

          {error ? (
            <div role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 p-4 text-center">
              <p>{error}</p>
              <button type="button" onClick={() => setRetry(value => value + 1)} className="mt-2 min-h-11 underline">
                {t("Try again")}
              </button>
            </div>
          ) : null}

          {loading ? (
            <PageLoading as="p" role="status" className="py-6 text-center text-sm text-white/60">{t("Loading calendar…")}</PageLoading>
          ) : !error && view === "agenda" ? (
            <section aria-label={t("Weekly agenda")} className="space-y-3">
              {agendaDays.map(day => {
                const key = dateKey(day);
                const dayEvents = eventsByDate.get(key) ?? [];
                return (
                  <section key={key} aria-labelledby={`agenda-${key}`} className={`rounded-lg border p-4 ${key === today ? "border-green-400/40 bg-green-400/5" : "border-white/10 bg-white/5"}`}>
                    <h3 id={`agenda-${key}`} className="font-semibold text-green-200">
                      {key === today ? `${t("Today")} · ` : ""}
                      <time dateTime={key}>{day.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric" })}</time>
                    </h3>
                    {dayEvents.length === 0 ? (
                      <p className="mt-2 text-sm text-white/50">{t("Nothing scheduled.")}</p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {dayEvents.map(event => (
                          <li key={event.id}>
                            {event.kind === "custom" ? (
                              <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                                <span className="block text-xs font-medium text-purple-200">{t("Event")}</span>
                                <span className="mt-1 block break-words">{event.title}</span>
                                {event.detail && <span className="mt-1 block break-words text-sm text-white/65">{event.detail}</span>}
                                <div className="mt-2 flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const customEvent = customEvents.find(
                                        (item) => item.id === event.customEventId
                                      );
                                      if (customEvent) openEventEditor(customEvent);
                                    }}
                                    className="min-h-11 rounded border border-white/20 px-3 py-1 text-xs hover:bg-white/10"
                                  >
                                    {t("Edit event")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const customEvent = customEvents.find(
                                        (item) => item.id === event.customEventId
                                      );
                                      if (customEvent) setEventToDelete(customEvent);
                                    }}
                                    className="min-h-11 rounded border border-red-300/30 px-3 py-1 text-xs text-red-200 hover:bg-red-400/10"
                                  >
                                    {t("Delete event")}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <Link href={event.href ?? "/calendar"} className="block min-h-11 rounded-lg border border-white/10 bg-black/20 p-3 hover:bg-white/10">
                                <span className={`block text-xs font-medium ${event.kind === "reminder" ? "text-amber-200" : event.kind === "dryhop" ? "text-lime-200" : event.kind === "coldcrash" ? "text-cyan-200" : event.kind === "planned" ? "text-orange-200" : event.kind === "finish" ? "text-blue-200" : "text-green-200"}`}>
                                  {event.kind === "reminder" ? t("Reminder") : event.kind === "dryhop" ? t("Dry hopping") : event.kind === "coldcrash" ? t("Cold crash") : event.kind === "planned" ? t("Planned brew") : event.kind === "finish" ? t("Batch finished") : t("Batch started")}
                                </span>
                                <span className="mt-1 block break-words">{event.title}</span>
                                {event.detail && <span className="mt-1 block break-words text-sm text-white/65">{event.detail}</span>}
                              </Link>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </section>
          ) : null}

          {!error && !loading && view === "month" && <div className="grid grid-cols-7 overflow-hidden rounded-lg border border-white/10">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
              <div key={weekday} className="border-b border-white/10 bg-white/5 p-2 text-center text-xs text-white/60">
                <span className="hidden sm:inline">{t(weekday)}</span>
                <span className="sm:hidden">{t(weekday).slice(0, 1)}</span>
              </div>
            ))}
            {days.map((day) => {
              const key = dateKey(day);
              const dayEvents = eventsByDate.get(key) ?? [];
              const inMonth = day.getMonth() === month.getMonth();
              return (
                <button
                  type="button"
                  key={key}
                  onClick={() => setSelectedDate(key)}
                  aria-pressed={selectedDate === key}
                  aria-label={`${day.toLocaleDateString(locale, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}${dayEvents.length ? `, ${dayEvents.length} ${t("events")}` : ""}`}
                  className={`min-h-20 border-b border-r border-white/10 p-1.5 text-left transition sm:min-h-24 sm:p-2 ${
                    inMonth ? "bg-black/20" : "bg-black/40 text-white/35"
                  } ${selectedDate === key ? "ring-2 ring-inset ring-green-400" : "hover:bg-white/10"} ${
                    key === today ? "text-green-200" : ""
                  }`}
                >
                  <span className={`text-xs ${key === today ? "font-bold" : ""}`}>{day.getDate()}</span>
                  <span className="mt-1 flex flex-col gap-1">
                    {dayEvents.slice(0, 2).map((event) => (
                      <span
                        key={event.id}
                        className={`truncate rounded px-1 py-0.5 text-[10px] leading-tight sm:text-xs ${
                          event.kind === "custom"
                            ? "bg-purple-400/20 text-purple-200"
                            : event.kind === "reminder"
                            ? "bg-amber-400/20 text-amber-200"
                            : event.kind === "dryhop"
                            ? "bg-lime-300/25 text-lime-100"
                            : event.kind === "coldcrash"
                            ? "bg-cyan-300/25 text-cyan-100"
                            : event.kind === "planned"
                            ? "bg-orange-400/25 text-orange-100"
                            : event.kind === "finish"
                              ? "bg-blue-400/20 text-blue-200"
                              : "bg-green-400/20 text-green-200"
                        }`}
                      >
                        {event.title}
                      </span>
                    ))}
                    {dayEvents.length > 2 && (
                      <span className="text-[10px] text-white/50">+{dayEvents.length - 2} {t("more")}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>}

          {isPremium === false && !loading && !error && (
            <div className="mt-6">
              <PremiumFeaturePrompt
                feature={t("More calendar planning")}
                description={t("Your upcoming seven-day agenda is included with the free plan.")}
                benefits={[
                  t("See the full month at a glance."),
                  t("Navigate across weeks and months."),
                  t("Export your schedule to calendar apps with an iCalendar (.ics) file."),
                ]}
              />
            </div>
          )}
        </section>

        {!error && !loading && <section aria-live="polite" className="mt-6 rounded-lg border border-white/10 bg-white/5 p-4">
          {view === "month" && <>
          <h2 className="text-lg font-semibold text-green-300">
            {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(locale, {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </h2>
          {loading ? (
            <PageLoading as="p" className="mt-3 text-sm text-white/60">{t("Loading calendar…")}</PageLoading>
          ) : selectedEvents.length === 0 ? (
            <p className="mt-3 text-sm text-white/60">{t("No events scheduled.")}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {selectedEvents.map((event) => (
                <li key={event.id}>
                  {event.kind === "custom" ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-3">
                      <div>
                        <span className="block text-xs font-medium text-purple-200">{t("Event")}</span>
                        <span>{event.title}</span>
                        {event.detail && <span className="block text-sm text-white/60">{event.detail}</span>}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const customEvent = customEvents.find(
                              (item) => item.id === event.customEventId
                            );
                            if (customEvent) openEventEditor(customEvent);
                          }}
                          className="min-h-11 rounded border border-white/20 px-3 py-1 text-xs hover:bg-white/10"
                        >
                          {t("Edit event")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const customEvent = customEvents.find(
                              (item) => item.id === event.customEventId
                            );
                            if (customEvent) setEventToDelete(customEvent);
                          }}
                          className="min-h-11 rounded border border-red-300/30 px-3 py-1 text-xs text-red-200 hover:bg-red-400/10"
                        >
                          {t("Delete event")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Link
                      href={event.href ?? "/calendar"}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-3 hover:bg-white/10"
                    >
                      <span>{event.title}</span>
                      {event.detail && <span className="text-sm text-white/60">{event.detail}</span>}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          </>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => openEventEditor()}
              className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-600"
            >
              {t("Add event")}
            </button>
            {eventStatus && <p role="status" className="text-sm text-green-200">{eventStatus}</p>}
            {eventError && !eventFormOpen && <p role="alert" className="text-sm text-red-200">{eventError}</p>}
          </div>
          {eventEditor}
        </section>}

        {isPremium !== null && !loading && !error && (
        <div className="mt-4 flex flex-wrap justify-center gap-4 text-xs text-white/65">
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-green-300" />{t("Batch started")}</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-blue-300" />{t("Batch finished")}</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-amber-300" />{t("Reminder")}</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-lime-300" />{t("Dry hopping")}</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-cyan-300" />{t("Cold crash")}</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-orange-300" />{t("Planned brew")}</span>
          <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-purple-300" />{t("Event")}</span>
        </div>
        )}
      </div>
      <ConfirmDialog
        open={eventToDelete !== null}
        title={t("Delete this event?")}
        message={eventToDelete?.title ?? ""}
        confirmLabel={t("Delete event")}
        onConfirm={deleteCalendarEvent}
        onCancel={() => setEventToDelete(null)}
      />
    </main>
  );
}
