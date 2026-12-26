"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { useTranslation } from "@/lib/i18n/useTranslation";
import HomePreview, { type WorkflowStep } from "./HomePreview";

type Step = {
  id: WorkflowStep;
  title: string;
  next: string;
  heading: string;
  summary: string;
  points: { text: string; plan?: "Premium" | "Pro" }[];
  icon: ReactNode;
};

const steps: Step[] = [
  {
    id: "recipe",
    title: "Recipe",
    next: "Next: Fermentation",
    heading: "Start with a recipe you trust",
    summary: "Build your own or start from one another brewer has shared.",
    points: [
      { text: "See strength, color and bitterness while you build" },
      { text: "Recipes for beer, wine, mead, cider and more" },
      { text: "See which ingredients you already have" },
      { text: "Get a shopping list for the rest", plan: "Premium" },
    ],
    icon: <><path d="M5 4a2 2 0 0 1 2-2h12v16H7a2 2 0 0 0-2 2z" /><path d="M5 20a2 2 0 0 0 2 2h12v-4M9 7h6M9 11h4" /></>,
  },
  {
    id: "fermentation",
    title: "Fermentation",
    next: "Next: Packaging",
    heading: "Know what is happening in the fermenter",
    summary: "Gravity, temperature, photos and notes, gathered on one page.",
    points: [
      { text: "Log gravity and temperature readings" },
      { text: "See them as a graph, with the current ABV", plan: "Premium" },
      { text: "Get reminders for dry hops, cold crash and packaging" },
      { text: "Let a hydrometer or camera report by itself", plan: "Pro" },
    ],
    icon: <><path d="M9 2h6M10 2v6L4.5 18a2.7 2.7 0 0 0 2.4 4h10.2a2.7 2.7 0 0 0 2.4-4L14 8V2" /><path d="M7 14.5h10" /></>,
  },
  {
    id: "packaging",
    title: "Packaging",
    next: "Next: Tasting",
    heading: "Know what is on tap",
    summary: "Bottle it or keg it, and keep track of what is left.",
    points: [
      { text: "See every keg and gas cylinder in your Taproom" },
      { text: "Keep the label design with the batch" },
      { text: "Follow bottles as they age, with a date for the next tasting" },
    ],
    icon: <path d="M7 5h10v15a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM9 5V2h6v3M7 10h10M7 17h10" />,
  },
  {
    id: "tasting",
    title: "Tasting",
    next: "See the next batch",
    heading: "Remember how it really tasted",
    summary: "Write it down while the glass is still in your hand.",
    points: [
      { text: "Save tasting notes with the batch, its readings and its photos" },
      { text: "Add new tastings as the flavor develops" },
      { text: "Keep your notes private or share the result" },
    ],
    icon: <><path d="M6 3h11l-1.2 17a2 2 0 0 1-2 2H9.2a2 2 0 0 1-2-2z" /><path d="M6.5 9h10" /></>,
  },
  {
    id: "improve",
    title: "Next batch",
    next: "",
    heading: "Make the next one better",
    summary: "Everything you logged is there when you brew it again.",
    points: [
      { text: "See how close you came to the recipe" },
      { text: "Compare batches side by side", plan: "Premium" },
      { text: "Keep earlier versions as your recipe changes", plan: "Premium" },
    ],
    icon: <><path d="M3 17l6-6 4 4 8-9" /><path d="M15 6h6v6" /></>,
  },
];

const PLAN_NOTES = {
  Premium: { mark: "*", text: "Part of the Premium experience" },
  Pro: { mark: "**", text: "Part of the Pro experience" },
} as const;

const actionClass =
  "flex min-h-11 items-center justify-center rounded-lg bg-green-700 px-5 py-2 text-sm font-semibold text-white transition hover:bg-green-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300";

export default function HomeWorkflow({ signupSource }: { signupSource?: "visit_card" }) {
  const { t } = useTranslation();
  const [activeIndex, setActiveIndex] = useState(0);
  const [signedIn, setSignedIn] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  const active = steps[activeIndex];

  useEffect(() => {
    const { data } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  function select(index: number) {
    setActiveIndex(index);
    document.getElementById(`workflow-tab-${steps[index].id}`)?.focus({ preventScroll: true });
  }

  function handleKeyDown(event: KeyboardEvent, index: number) {
    const target = {
      ArrowRight: (index + 1) % steps.length,
      ArrowLeft: (index + steps.length - 1) % steps.length,
      Home: 0,
      End: steps.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  }

  function showNext() {
    select(activeIndex + 1);
    // On phones the button sits below the example, so bring the new step into view.
    if (tabsRef.current && tabsRef.current.getBoundingClientRect().top < 0) {
      tabsRef.current.scrollIntoView({ block: "start" });
    }
  }

  return (
    <div className="mt-7">
      <div ref={tabsRef} role="tablist" aria-label={t("Follow Your Batch")} className="relative -mx-3 grid scroll-mt-20 grid-cols-5 sm:mx-0">
        <span aria-hidden="true" className="absolute left-[10%] right-[10%] top-[27px] h-0.5 bg-white/15">
          <span
            className="block h-full bg-green-400 transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${(activeIndex / (steps.length - 1)) * 100}%` }}
          />
        </span>
        {steps.map((step, index) => {
          const selected = index === activeIndex;
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              id={`workflow-tab-${step.id}`}
              aria-selected={selected}
              aria-controls="workflow-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveIndex(index)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              title={t(step.title)}
              className={`group relative flex min-w-0 flex-col items-center rounded-xl py-1.5 text-[10px] font-semibold leading-tight min-[440px]:text-[11px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-300 sm:text-sm ${selected ? "text-white" : "text-white/70 hover:text-white"}`}
            >
              <span
                className={`mb-2 flex h-11 w-11 items-center justify-center rounded-full border-2 transition ${
                  selected
                    ? "border-green-400 bg-green-700 text-white ring-4 ring-green-500/20"
                    : index < activeIndex
                      ? "border-green-400 bg-zinc-900 text-green-300"
                      : "border-white/20 bg-zinc-900 group-hover:border-green-300"
                }`}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{step.icon}</svg>
              </span>
              <span className={selected ? "whitespace-nowrap" : "whitespace-nowrap max-[374px]:sr-only"}>{t(step.title)}</span>
            </button>
          );
        })}
      </div>

      <div
        id="workflow-panel"
        role="tabpanel"
        aria-labelledby={`workflow-tab-${active.id}`}
        className="mt-5 grid overflow-hidden rounded-xl border border-white/10 bg-zinc-950/85 text-left md:min-h-[29rem] md:grid-cols-2 md:grid-rows-[1fr_auto]"
      >
        <div className="p-5 md:p-7 md:pb-0">
          <p className="text-xs text-white/60">
            {t("Step {current} of {total}")
              .replace("{current}", String(activeIndex + 1))
              .replace("{total}", String(steps.length))}
          </p>
          <h3 className="mt-1 text-xl font-bold leading-snug sm:text-2xl">{t(active.heading)}</h3>
          <p className="mt-2 text-white/75">{t(active.summary)}</p>
          <ul className="mt-4 space-y-2 text-sm text-white/85">
            {active.points.map((point) => (
              <li key={point.text} className="flex gap-2">
                <span aria-hidden="true" className="text-green-300">✓</span>
                <span>
                  {t(point.text)}
                  {point.plan && (
                    <>
                      {"\u00a0"}
                      <span aria-hidden="true" className="font-semibold text-amber-200">{PLAN_NOTES[point.plan].mark}</span>
                      <span className="sr-only"> ({t(point.plan)})</span>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <HomePreview step={active.id} />
        <div className="p-5 md:col-start-1 md:row-start-2 md:justify-self-start md:p-7">
          {active.next ? (
            <button type="button" onClick={showNext} className={`${actionClass} w-full md:w-auto`}>
              {t(active.next)}<span aria-hidden="true" className="ml-1.5">→</span>
            </button>
          ) : signedIn ? (
            <Link href="/dashboard" className={actionClass}>{t("Go to dashboard")}</Link>
          ) : (
            <Link href={signupSource ? `/auth/signup?utm_source=${signupSource}` : "/auth/signup"} className={actionClass}>
              {t("Create a free account")}
            </Link>
          )}
          {(["Premium", "Pro"] as const)
            .filter((plan) => active.points.some((point) => point.plan === plan))
            .map((plan) => (
              <p key={plan} className="mt-3 text-xs text-white/60">
                <span aria-hidden="true" className="font-semibold text-amber-200">{PLAN_NOTES[plan].mark}</span>{" "}
                {t(PLAN_NOTES[plan].text)}
              </p>
            ))}
        </div>
      </div>
    </div>
  );
}
