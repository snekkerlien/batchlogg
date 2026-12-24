"use client";

import { hopAdditionsDue, stepAdditions, type BrewDayQuest } from "@/lib/brewing/brewDayChecklist";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatClock, type BrewDayEvent, type CompletedStep, type SessionAction } from "./brewDayRoomShared";
import { hopTitle } from "./QuestPath";
import { timerLabel } from "./SharedTimer";

export default function MobileBrewBar({
  event,
  quest,
  completed,
  now,
  percent,
  canWrite,
  busyKey,
  onAction,
}: {
  event: BrewDayEvent;
  quest: BrewDayQuest;
  completed: Map<string, CompletedStep>;
  now: number;
  percent: number;
  canWrite: boolean;
  busyKey: string | null;
  onAction: (action: SessionAction) => void;
}) {
  const { t } = useTranslation();
  const startedAt = event.timer_started_at ? Date.parse(event.timer_started_at) : null;
  const endsAt = event.timer_ends_at ? Date.parse(event.timer_ends_at) : null;
  const timerActive = Boolean(event.timer_step_id && startedAt !== null && endsAt !== null);
  const remainingMs = timerActive ? Math.max(0, endsAt! - now) : 0;
  const timerDone = timerActive && remainingMs === 0;
  const dueHop = timerActive
    ? hopAdditionsDue(stepAdditions(quest, event.timer_step_id), remainingMs).due.find((hop) => !completed.has(hop.id)) ?? null
    : null;
  const nextStep = quest.steps.find((step) => !completed.has(step.id)) ?? null;
  const next = dueHop
    ? { id: dueHop.id, title: hopTitle(dueHop, t), anchor: `step-${event.timer_step_id}` }
    : nextStep
      ? { id: nextStep.id, title: t(nextStep.title), anchor: `step-${nextStep.id}` }
      : null;
  const busy = next ? busyKey === `step:${next.id}` : false;

  return (
    <div className="sticky bottom-0 z-40 -mx-3 mt-5 sm:-mx-8 lg:hidden">
      <div className="border-t border-white/15 bg-[#0b0b0b]/95 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 shadow-[0_-8px_24px_rgba(0,0,0,0.6)] backdrop-blur-md sm:px-8">
        <div className="mb-2 h-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
          <div
            className="h-full rounded-full bg-gradient-to-r from-green-500 via-lime-400 to-amber-300 transition-[width] duration-700"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex items-center gap-3">
          {timerActive && (
            <a
              href="#shared-timer"
              className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-center leading-tight ${
                dueHop || timerDone
                  ? "animate-pulse border-amber-300/60 bg-amber-500/20 text-amber-100"
                  : "border-sky-300/30 bg-sky-500/10 text-sky-100"
              }`}
            >
              <span className="block text-[10px] font-semibold uppercase tracking-wider opacity-80">
                {dueHop ? t("Addition time!") : timerLabel(event.timer_step_id!, t)}
              </span>
              <span className="block font-mono text-lg font-bold tabular-nums">{formatClock(remainingMs)}</span>
            </a>
          )}
          <a href={next ? `#${next.anchor}` : "#brew-quest-heading"} className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              {next ? t("Next up") : t("Quest complete!")} · {percent}%
            </span>
            <span className="line-clamp-2 text-sm font-semibold leading-tight text-white">
              {next ? next.title : "🏆"}
            </span>
          </a>
          {canWrite && next && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAction({ action: "complete_step", stepId: next.id })}
              aria-label={`${t("Complete")}: ${next.title}`}
              className="min-h-11 shrink-0 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-green-900/40 hover:bg-green-500 active:scale-95 disabled:opacity-60"
            >
              {busy ? t("Saving…") : `✓ ${t("Complete")}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
