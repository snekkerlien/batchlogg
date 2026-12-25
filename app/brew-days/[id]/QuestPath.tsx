"use client";

import { Qty, UnitAwareText } from "@/app/components/Units";
import BrewStepTargets from "@/app/components/BrewStepTargets";
import { defaultTimerMinutes, questItemIds, stepAdditions, type BrewDayQuest, type HopAddition } from "@/lib/brewing/brewDayChecklist";
import { useTranslation } from "@/lib/i18n/useTranslation";
import type { CompletedStep, SessionAction } from "./brewDayRoomShared";

export function hopTitle(hop: HopAddition, t: (key: string) => string) {
  return t(hop.kind === "whirlpool" ? "Whirlpool {hop} for {minutes} min" : "Add {hop} at {minutes} min")
    .replace("{hop}", () => hop.name)
    .replace("{minutes}", String(hop.minutes));
}

export default function QuestPath({
  quest,
  brewProcess,
  completed,
  canWrite,
  busyKey,
  activeTimerId,
  onAction,
}: {
  quest: BrewDayQuest;
  brewProcess: unknown;
  completed: Map<string, CompletedStep>;
  canWrite: boolean;
  busyKey: string | null;
  activeTimerId: string | null;
  onAction: (action: SessionAction) => void;
}) {
  const { t, language } = useTranslation();
  const localizer = language === "nb" ? "nb-NO" : "en-GB";
  const itemIds = questItemIds(quest);
  const totalItems = itemIds.length;
  const doneItems = itemIds.filter((id) => completed.has(id)).length;
  const percent = totalItems ? Math.round((doneItems / totalItems) * 100) : 0;
  const nextStepId = quest.steps.find((step) => !completed.has(step.id))?.id ?? null;

  function completedBy(id: string) {
    const entry = completed.get(id);
    if (!entry) return null;
    return t("Completed by {name} at {time}")
      .replace("{name}", () => entry.username)
      .replace("{time}", new Date(entry.completed_at).toLocaleTimeString(localizer, { hour: "2-digit", minute: "2-digit" }));
  }

  function toggleButton(id: string, label: string, primary: boolean) {
    const done = completed.has(id);
    const busy = busyKey === `step:${id}`;
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => onAction({ action: done ? "undo_step" : "complete_step", stepId: id })}
        aria-label={`${done ? t("Undo") : t("Complete")}: ${label}`}
        className={done
          ? "min-h-9 rounded-lg px-3 py-1.5 text-xs text-white/55 underline-offset-2 hover:text-white hover:underline disabled:opacity-60"
          : primary
            ? "min-h-10 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-green-900/40 hover:bg-green-500 disabled:opacity-60"
            : "min-h-10 rounded-lg border border-white/20 px-3 py-2 text-sm text-white/85 hover:bg-white/10 disabled:opacity-60"}
      >
        {busy ? t("Saving…") : done ? t("Undo") : primary ? t("Complete step") : t("Complete")}
      </button>
    );
  }

  return (
    <section aria-labelledby="brew-quest-heading" className="scroll-mt-4 rounded-xl border border-white/10 bg-black/60 p-3 backdrop-blur-md sm:p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">{t("Brew quest")}</p>
          <h2 id="brew-quest-heading" className="text-xl font-bold text-white">
            {percent === 100 ? t("Quest complete!") : t("Work through the brew together")}
          </h2>
        </div>
        <p className="text-sm font-semibold text-green-200">
          {t("{done} of {total} done").replace("{done}", String(doneItems)).replace("{total}", String(totalItems))}
        </p>
      </div>
      <div
        className="mb-6 h-3 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={t("Brew quest progress")}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-green-500 via-lime-400 to-amber-300 transition-[width] duration-700"
          style={{ width: `${percent}%` }}
        />
      </div>

      <ol className="relative space-y-1">
        {quest.steps.map((step, index) => {
          const done = completed.has(step.id);
          const isNext = step.id === nextStepId;
          const timerMinutes = defaultTimerMinutes(quest, step.id);
          const isLast = index === quest.steps.length - 1;
          const hops = stepAdditions(quest, step.id);
          return (
            <li key={step.id} id={`step-${step.id}`} className="relative flex scroll-mt-4 gap-3 sm:gap-4">
              <div className="flex flex-col items-center">
                <span
                  aria-hidden="true"
                  className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors sm:h-10 sm:w-10 sm:text-sm ${
                    done
                      ? "brew-day-pop border-green-400 bg-green-600 text-white"
                      : isNext
                        ? "border-amber-300 bg-amber-500/20 text-amber-100 shadow-[0_0_18px_rgba(252,211,77,0.45)]"
                        : "border-white/20 bg-black/40 text-white/50"
                  }`}
                >
                  {done ? "✓" : index + 1}
                </span>
                {!isLast && <span aria-hidden="true" className={`w-0.5 flex-1 ${done ? "bg-green-500/70" : "bg-white/15"}`} />}
              </div>
              <div className={`mb-3 min-w-0 flex-1 rounded-lg border p-3 transition-colors sm:mb-4 sm:p-4 ${
                isNext ? "border-amber-300/40 bg-amber-500/10" : done ? "border-green-400/20 bg-green-900/10" : "border-white/10 bg-white/5"
              }`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    {isNext && (
                      <p className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-amber-200">
                        <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
                        {t("Next up")}
                      </p>
                    )}
                    <h3 className={`font-semibold ${done ? "text-green-100" : "text-white"}`}>{t(step.title)}</h3>
                    <p className="mt-1 text-sm text-white/60">{t(step.description)}</p>
                    <BrewStepTargets process={brewProcess} stepId={step.id} />
                    {done && <p className="mt-2 text-xs text-green-300">{completedBy(step.id)}</p>}
                  </div>
                  {canWrite && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2 [&>button]:flex-1 sm:[&>button]:flex-none">
                      {timerMinutes !== null && !done && (
                        <button
                          type="button"
                          disabled={busyKey === "timer"}
                          onClick={() => onAction({ action: "start_timer", timerId: step.id, minutes: timerMinutes })}
                          className={`min-h-10 whitespace-nowrap rounded-lg border px-3 py-2 text-sm disabled:opacity-60 ${
                            activeTimerId === step.id
                              ? "border-sky-300/50 bg-sky-500/20 text-sky-100"
                              : "border-sky-300/30 text-sky-100 hover:bg-sky-500/15"
                          }`}
                        >
                          {activeTimerId === step.id
                            ? t("Restart timer")
                            : t("Start {minutes} min timer").replace("{minutes}", String(timerMinutes))}
                        </button>
                      )}
                      {toggleButton(step.id, t(step.title), isNext)}
                    </div>
                  )}
                </div>

                {hops.length > 0 && (
                  <ul className="mt-4 space-y-2 border-t border-white/10 pt-3" aria-label={t(step.id === "whirlpool" ? "Whirlpool additions" : "Boil additions")}>
                    {hops.map((hop) => {
                      const hopDone = completed.has(hop.id);
                      return (
                        <li key={hop.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/30 px-3 py-2">
                          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                            <span aria-hidden="true" className={hopDone ? "text-green-300" : "text-lime-300"}>
                              {hopDone ? "✓" : hop.kind === "additive" ? "🧂" : "🌿"}
                            </span>
                            <span className={hopDone ? "text-white/60 line-through" : "text-white/90"}>
                              {hopTitle(hop, t)}
                              {hop.amount && (
                                <span className="text-white/55"> · {hop.kind === "additive"
                                  ? <UnitAwareText text={hop.amount} />
                                  : <Qty kind="g" value={hop.amount} />}
                                </span>
                              )}
                              {hop.temperatureC !== undefined && (
                                <span className="text-white/55"> · <UnitAwareText text={`${hop.temperatureC} °C`} /></span>
                              )}
                            </span>
                          </span>
                          {canWrite && toggleButton(hop.id, hopTitle(hop, t), false)}
                          {hopDone && <span className="w-full text-xs text-green-300">{completedBy(hop.id)}</span>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {quest.additions.length > 0 && (
        <AdditionsReference additions={quest.additions} t={t} />
      )}
    </section>
  );
}

function AdditionsReference({
  additions,
  t,
}: {
  additions: BrewDayQuest["additions"];
  t: (key: string) => string;
}) {
  const groups = [
    { stage: "brew_day", title: t("Additives for the Brew Day") },
    { stage: "secondary", title: t("Save for secondary") },
  ] as const;
  return (
    <div className="mt-2 rounded-lg border border-white/10 bg-white/5 p-4">
      <h3 className="font-semibold text-white">🧂 {t("Recipe additives")}</h3>
      <p className="mt-1 text-xs text-white/55">{t("Have these ready. They are listed exactly as written in the recipe.")}</p>
      {groups.map(({ stage, title }) => {
        const items = additions.filter((item) => item.stage === stage);
        if (!items.length) return null;
        return (
          <div key={stage} className="mt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-200/80">{title}</p>
            <ul className="mt-1 space-y-1 text-sm">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap justify-between gap-2 rounded bg-black/30 px-3 py-1.5">
                  <span className="text-white/85"><UnitAwareText text={item.name} /></span>
                  {item.amount && <span className="font-medium text-white/70"><UnitAwareText text={item.amount} /></span>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
