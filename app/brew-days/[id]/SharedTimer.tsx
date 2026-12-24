"use client";

import { useEffect, useRef, useState } from "react";
import {
  CUSTOM_TIMER_ID,
  MAX_TIMER_MINUTES,
  defaultTimerMinutes,
  hopAdditionsDue,
  stepAdditions,
  type BrewDayQuest,
} from "@/lib/brewing/brewDayChecklist";
import { useTranslation } from "@/lib/i18n/useTranslation";
import {
  formatClock,
  playAlarmSound,
  unlockAlarmSound,
  type BrewDayEvent,
  type CompletedStep,
  type SessionAction,
} from "./brewDayRoomShared";
import { hopTitle } from "./QuestPath";

const SOUND_STORAGE_KEY = "brew-day-timer-sound";

export function timerLabel(timerId: string, t: (key: string) => string) {
  switch (timerId) {
    case "mash": return t("Mash");
    case "sparge": return t("Sparge");
    case "boil": return t("Boil");
    case "whirlpool": return t("Whirlpool");
    case "chill": return t("Chill");
    default: return t("Custom timer");
  }
}

export default function SharedTimer({
  event,
  quest,
  now,
  completed,
  canWrite,
  busy,
  onAction,
}: {
  event: BrewDayEvent;
  quest: BrewDayQuest;
  now: number;
  completed: Map<string, CompletedStep>;
  canWrite: boolean;
  busy: boolean;
  onAction: (action: SessionAction) => void;
}) {
  const { t } = useTranslation();
  const [soundOn, setSoundOn] = useState(true);
  const [customMinutes, setCustomMinutes] = useState("10");
  const [alert, setAlert] = useState("");
  const announced = useRef<Set<string>>(new Set());
  const seededTimer = useRef<string | null>(null);

  useEffect(() => {
    setSoundOn(window.localStorage.getItem(SOUND_STORAGE_KEY) !== "off");
  }, []);

  const startedAt = event.timer_started_at ? Date.parse(event.timer_started_at) : null;
  const endsAt = event.timer_ends_at ? Date.parse(event.timer_ends_at) : null;
  const active = Boolean(event.timer_step_id && startedAt !== null && endsAt !== null);
  const totalMs = active ? endsAt! - startedAt! : 0;
  const remainingMs = active ? Math.max(0, endsAt! - now) : 0;
  const finished = active && remainingMs === 0;
  const isBoil = active && event.timer_step_id === "boil";
  const additions = active ? stepAdditions(quest, event.timer_step_id) : [];
  const hopStatus = hopAdditionsDue(additions, remainingMs);
  const dueHops = hopStatus.due.filter((hop) => !completed.has(hop.id));
  const timerKey = active ? `${event.timer_step_id}:${event.timer_started_at}` : null;

  useEffect(() => {
    if (!timerKey) {
      seededTimer.current = null;
      return;
    }
    const keys = [
      ...dueHops.map((hop) => `${timerKey}:${hop.id}`),
      ...(finished ? [`${timerKey}:done`] : []),
    ];
    if (seededTimer.current !== timerKey) {
      seededTimer.current = timerKey;
      const alreadyRunning = now - (startedAt ?? now) > 5000;
      if (alreadyRunning) {
        keys.forEach((key) => announced.current.add(key));
        return;
      }
    }
    const fresh = keys.filter((key) => !announced.current.has(key));
    if (!fresh.length) return;
    fresh.forEach((key) => announced.current.add(key));
    const finishedNow = fresh.some((key) => key.endsWith(":done"));
    const hop = dueHops.find((item) => fresh.includes(`${timerKey}:${item.id}`));
    setAlert(finishedNow
      ? t("Time is up: {timer}!").replace("{timer}", timerLabel(event.timer_step_id ?? CUSTOM_TIMER_ID, t))
      : hop
        ? t(hop.kind === "additive" ? "Addition time! {hop}" : "Hop time! {hop}").replace("{hop}", () => hopTitle(hop, t))
        : "");
    if (soundOn) playAlarmSound();
  }, [dueHops, event.timer_step_id, finished, now, soundOn, startedAt, t, timerKey]);

  function toggleSound() {
    unlockAlarmSound();
    setSoundOn((current) => {
      window.localStorage.setItem(SOUND_STORAGE_KEY, current ? "off" : "on");
      return !current;
    });
  }

  const presets = quest.steps
    .map((step) => ({ id: step.id, minutes: defaultTimerMinutes(quest, step.id) }))
    .filter((preset): preset is { id: string; minutes: number } => preset.minutes !== null);
  const parsedCustom = Number(customMinutes);
  const customValid = Number.isInteger(parsedCustom) && parsedCustom >= 1 && parsedCustom <= MAX_TIMER_MINUTES;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const progress = active && totalMs > 0 ? 1 - remainingMs / totalMs : 0;

  return (
    <section aria-labelledby="shared-timer-heading" className="rounded-xl border border-white/10 bg-black/60 p-4 backdrop-blur-md sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="shared-timer-heading" className="text-sm font-semibold uppercase tracking-widest text-sky-300">
          {t("Shared timer")}
        </h2>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundOn}
          className="min-h-9 rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10"
        >
          {soundOn ? t("🔔 Sound on") : t("🔕 Sound off")}
        </button>
      </div>

      {active ? (
        <div className="flex flex-col items-center text-center">
          <div className="relative h-36 w-36">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="10" />
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke={finished ? "#f87171" : isBoil ? "#fbbf24" : "#38bdf8"}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - progress)}
                className="transition-[stroke-dashoffset] duration-1000 ease-linear"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`font-mono text-3xl font-bold tabular-nums ${finished ? "animate-pulse text-red-300" : "text-white"}`}>
                {formatClock(remainingMs)}
              </span>
              <span className="text-xs text-white/60">{timerLabel(event.timer_step_id ?? CUSTOM_TIMER_ID, t)}</span>
            </div>
          </div>
          <p className="sr-only" aria-live="polite">
            {finished ? t("Time is up: {timer}!").replace("{timer}", timerLabel(event.timer_step_id ?? CUSTOM_TIMER_ID, t)) : ""}
          </p>
          {event.timer_started_by_name && (
            <p className="mt-2 text-xs text-white/50">
              {t("Started by {name}").replace("{name}", () => event.timer_started_by_name ?? "")}
            </p>
          )}

          {additions.length > 0 && (
            <div className="mt-4 w-full space-y-2 text-left">
              {dueHops.map((hop) => (
                <div key={hop.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/50 bg-amber-500/20 px-3 py-2">
                  <span className="flex items-center gap-2 text-sm font-semibold text-amber-100">
                    <span aria-hidden="true" className="h-2 w-2 animate-ping rounded-full bg-amber-300" />
                    {t("Add now:")} {hopTitle(hop, t)}
                  </span>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => onAction({ action: "complete_step", stepId: hop.id })}
                      className="min-h-9 rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-black hover:bg-amber-400"
                    >
                      {t("Mark added")}
                    </button>
                  )}
                </div>
              ))}
              {hopStatus.next && (
                <p className="rounded-lg bg-white/5 px-3 py-2 text-sm text-white/75">
                  {t("Next addition: {hop} in {time}")
                    .replace("{hop}", () => hopStatus.next!.name)
                    .replace("{time}", formatClock(remainingMs - hopStatus.next.minutes * 60_000))}
                </p>
              )}
            </div>
          )}

          {canWrite && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setAlert("");
                onAction({ action: "stop_timer" });
              }}
              className="mt-4 min-h-10 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-60"
            >
              {finished ? t("Clear timer") : t("Stop timer")}
            </button>
          )}
        </div>
      ) : (
        <div>
          <p className="mb-3 text-sm text-white/60">
            {canWrite ? t("Start a timer everyone sees at the same time.") : t("No timer is running.")}
          </p>
          {canWrite && (
            <>
              <div className="flex flex-wrap gap-2">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      unlockAlarmSound();
                      onAction({ action: "start_timer", timerId: preset.id, minutes: preset.minutes });
                    }}
                    className="min-h-10 rounded-full border border-sky-300/30 bg-sky-500/10 px-3 py-1.5 text-sm text-sky-100 hover:bg-sky-500/25 disabled:opacity-60"
                  >
                    {timerLabel(preset.id, t)} · {preset.minutes} {t("min")}
                  </button>
                ))}
              </div>
              <form
                className="mt-3 flex items-end gap-2"
                onSubmit={(formEvent) => {
                  formEvent.preventDefault();
                  if (!customValid) return;
                  unlockAlarmSound();
                  onAction({ action: "start_timer", timerId: CUSTOM_TIMER_ID, minutes: parsedCustom });
                }}
              >
                <label className="flex-1 text-xs text-white/60">
                  {t("Custom minutes")}
                  <input
                    type="number"
                    min={1}
                    max={MAX_TIMER_MINUTES}
                    step={1}
                    value={customMinutes}
                    onChange={(inputEvent) => setCustomMinutes(inputEvent.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-sm text-white"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy || !customValid}
                  className="min-h-10 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-60"
                >
                  {t("Start")}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {alert && (
        <div role="alert" className="brew-day-pop mt-4 flex items-center justify-between gap-2 rounded-lg border border-amber-300/50 bg-amber-500/25 p-3 text-sm font-semibold text-amber-50">
          <span>⏰ {alert}</span>
          <button type="button" onClick={() => setAlert("")} className="min-h-8 rounded px-2 text-xs underline">
            {t("Dismiss")}
          </button>
        </div>
      )}
    </section>
  );
}
