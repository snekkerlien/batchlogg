"use client";

import { useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";
import HomePreview from "./HomePreview";

const steps = [
  {
    id: "plan",
    title: "Plan",
    summary: "Build recipes and keep your ingredients ready for brew day.",
    points: [
      "Build recipes for beer, wine, mead, cider and more",
      "Calculate ABV, dilution and gravity",
      "Keep your inventory ready for brew day",
    ],
  },
  {
    id: "brew",
    title: "Brew",
    summary: "Track vessels, fermentation stages, measurements, and notes.",
    points: [
      "Follow every vessel and fermentation stage",
      "Log gravity readings, temperatures and notes",
      "Get reminders for the steps that matter",
    ],
  },
  {
    id: "improve",
    title: "Improve",
    summary: "Revisit batch history and use what you learned in your next recipe.",
    points: [
      "Look back on your full batch history",
      "Save finished batches as recipes",
      "Use insights to refine the next brew",
    ],
  },
] as const;

const batchJourney = [
  "Recipe creation",
  "Brew day",
  "Fermentation",
  "Packaging",
  "Tasting notes",
  "Improve next time",
] as const;

export default function HomeWorkflow() {
  const { t } = useTranslation();
  const [activeId, setActiveId] = useState<(typeof steps)[number]["id"]>("plan");
  const active = steps.find((step) => step.id === activeId) ?? steps[0];

  return (
    <div className="mt-6">
      <ol
        aria-label={t("Follow Your Batch")}
        className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      >
        {batchJourney.map((stage, index) => (
          <li
            key={stage}
            className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-left text-xs font-medium text-white/75 sm:text-sm"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green-500/15 text-[11px] font-bold text-green-200">
              {index + 1}
            </span>
            <span>{t(stage)}</span>
          </li>
        ))}
      </ol>
      <div role="tablist" aria-label={t("Plan a brew. Track every step. Improve the next.")}
        className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-xl border border-white/10 bg-black/40 p-1">
        {steps.map((step, index) => {
          const selected = step.id === activeId;
          return (
            <button key={step.id} type="button" role="tab" id={`workflow-tab-${step.id}`}
              aria-selected={selected} aria-controls="workflow-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveId(step.id)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                event.preventDefault();
                const next = steps[(index + (event.key === "ArrowRight" ? 1 : steps.length - 1)) % steps.length];
                setActiveId(next.id);
                document.getElementById(`workflow-tab-${next.id}`)?.focus();
              }}
              className={`min-h-11 rounded-lg px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-300 ${selected ? "bg-green-600 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"}`}>
              <span className="mr-1.5 text-xs opacity-70">{index + 1}</span>{t(step.title)}
            </button>
          );
        })}
      </div>
      <div id="workflow-panel" role="tabpanel" aria-labelledby={`workflow-tab-${active.id}`}
        className="mx-auto mt-5 max-w-xl rounded-xl border border-white/10 bg-white/5 p-5 text-left">
        <p className="font-semibold text-green-200">{t(active.summary)}</p>
        <ul className="mt-3 space-y-2 text-sm text-white/75">
          {active.points.map((point) => (
            <li key={point} className="flex gap-2">
              <span aria-hidden="true" className="text-green-300">✓</span>
              <span>{t(point)}</span>
            </li>
          ))}
        </ul>
      </div>
      <HomePreview step={active.id} />
    </div>
  );
}
