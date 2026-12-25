"use client";

import Link from "next/link";
import { useState } from "react";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import PrintLink from "@/app/components/PrintLink";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { Qty } from "@/app/components/Units";
import type { PlannedBrew, PlanStock } from "@/lib/brewing/plannedBrews";
import { PLANNED_BREW_ERROR_KEYS, SHOPPING_LIST_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { localDate } from "./PlanBrewDialog";
import PlanStockSummary from "./PlanStockSummary";
import VesselOptions from "./VesselOptions";

type Vessel = { id: string; nummer: number };

const BUTTON = "rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20 disabled:opacity-50";

export default function PlannedBrews({ plans, stock, vessels, emptyVessels, isPremium, startingRecipeId, startErrors, onStart, onChange, onDeleted }: {
  plans: PlannedBrew[];
  stock: Map<string, PlanStock> | null;
  vessels: Vessel[];
  emptyVessels: Vessel[];
  isPremium: boolean;
  startingRecipeId: string | null;
  startErrors: Record<string, string>;
  onStart: (plan: PlannedBrew, vesselId: string) => void;
  onChange: (plan: PlannedBrew) => void;
  onDeleted: () => Promise<void>;
}) {
  const { t, language } = useTranslation();
  // The plan that is asking for a vessel, and the vessel picked for it.
  const [choosing, setChoosing] = useState<{ id: string; vesselId: string } | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PlannedBrew | null>(null);
  const [listed, setListed] = useState<Record<string, "busy" | "done">>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const today = localDate();
  if (plans.length === 0) return null;

  function start(plan: PlannedBrew) {
    if (plan.kar_id && emptyVessels.some((vessel) => vessel.id === plan.kar_id)) onStart(plan, plan.kar_id);
    else setChoosing({ id: plan.id, vesselId: "" });
  }

  async function addMissing(plan: PlannedBrew) {
    const missing = stock?.get(plan.id)?.needs.filter((need) => need.missing > 0) ?? [];
    setListed((current) => ({ ...current, [plan.id]: "busy" }));
    setErrors((current) => ({ ...current, [plan.id]: "" }));
    try {
      for (let start = 0; start < missing.length; start += 100) {
        const response = await fetch("/api/shopping-list", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          // recipe_id would subtract what is in stock once more, so recipe_ids only tells what it is for.
          body: JSON.stringify({
            items: missing.slice(start, start + 100).map((need) => ({
              name: need.name.slice(0, 200), amount: need.missing, unit: need.unit.slice(0, 32), recipe_id: null,
              recipe_ids: [plan.recipe_id],
            })),
          }),
        });
        const result: { error?: string } = await response.json();
        if (!response.ok) throw new Error(translateApiError(result.error ?? "Could not add shopping-list items", t, SHOPPING_LIST_ERROR_KEYS));
      }
      setListed((current) => ({ ...current, [plan.id]: "done" }));
    } catch (error) {
      console.error("Could not add missing ingredients to the shopping list", error);
      setListed(({ [plan.id]: _failed, ...current }) => current);
      setErrors((current) => ({ ...current, [plan.id]: error instanceof Error ? error.message : t("Could not add shopping-list items") }));
    }
  }

  async function deletePlan() {
    if (!toDelete) return false;
    try {
      const response = await fetch(`/api/planned-brews?id=${encodeURIComponent(toDelete.id)}`, { method: "DELETE", credentials: "include" });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(translateApiError(result.error ?? "Could not delete the planned brew.", t, PLANNED_BREW_ERROR_KEYS));
      await onDeleted();
    } catch (error) {
      console.error("Could not delete the planned brew", error);
      setErrors((current) => ({ ...current, [toDelete.id]: error instanceof Error ? error.message : t("Could not delete the planned brew.") }));
    }
    return true;
  }

  const locale = language === "nb" ? "nb-NO" : "en-GB";

  return (
    <section id="planned-brews" aria-labelledby="planned-brews-title"
      className="mb-6 scroll-mt-6 overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-white/[0.09] via-white/[0.05] to-black/40 shadow-lg shadow-black/15">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
        <h2 id="planned-brews-title" className="font-semibold">
          {t("Planned brews")} <span className="ml-1 rounded-full bg-white/10 px-2 py-0.5 text-xs tabular-nums text-white/70">{plans.length}</span>
        </h2>
        <Link href="/calendar" className="shrink-0 text-sm text-green-200 hover:text-green-100 hover:underline">{t("Calendar")}</Link>
      </div>
      <ul className="divide-y divide-white/10">
        {plans.map((plan) => {
          const planStock = stock?.get(plan.id);
          const missing = planStock?.needs.filter((need) => need.missing > 0).length ?? 0;
          const vessel = vessels.find((item) => item.id === plan.kar_id);
          const date = new Date(`${plan.planned_date}T12:00:00`);
          const days = Math.round((date.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);
          const name = plan.recipe?.name || t("Unnamed recipe");
          const error = errors[plan.id] || startErrors[plan.recipe_id];
          const isOpen = opened === plan.id;
          const isStarting = startingRecipeId === plan.recipe_id;
          return (
            <li key={plan.id} className="px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:flex-nowrap">
                <time dateTime={plan.planned_date} className={`flex w-14 shrink-0 flex-col items-center overflow-hidden rounded-xl border text-center leading-none ${
                  days < 0 ? "border-amber-300/40" : days === 0 ? "border-green-400/50" : "border-white/15"
                }`}>
                  <span className={`w-full py-1 text-[11px] font-semibold uppercase ${
                    days < 0 ? "bg-amber-300/20 text-amber-100" : days === 0 ? "bg-green-400/20 text-green-100" : "bg-white/10 text-white/70"
                  }`}>{date.toLocaleDateString(locale, { month: "short" }).replace(".", "")}</span>
                  <span className="py-1.5 text-xl font-bold tabular-nums">{date.getDate()}</span>
                </time>
                <div className="min-w-0 flex-1 basis-0">
                  <h3 className="break-words font-bold leading-tight">
                    <Link href={`/my-recipes/${encodeURIComponent(plan.recipe_id)}`} className="hover:text-green-200">{name}</Link>
                  </h3>
                  <p className="mt-1 text-sm text-white/65">
                    <span className={days < 0 ? "font-semibold text-amber-200" : days === 0 ? "font-semibold text-green-200" : ""}>
                      {days < 0 ? t("Overdue") : new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day").replace(/^./, (letter) => letter.toLocaleUpperCase())}
                    </span>
                    {" · "}<Qty kind="volume" value={plan.volume_l} />
                    {vessel && ` · ${t("Vessel")} ${vessel.nummer}`}
                  </p>
                  {planStock && planStock.needs.length > 0 && (
                    <p className={`mt-1 flex items-center gap-1.5 text-sm ${missing ? "text-amber-200" : "text-green-200"}`}>
                      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${missing ? "bg-amber-300" : "bg-green-400"}`} />
                      {missing === 0 ? t("All ingredients are reserved") : missing === 1 ? t("1 ingredient is missing") : t("{count} ingredients are missing").replace("{count}", String(missing))}
                    </p>
                  )}
                </div>
                <div className="flex basis-full items-center gap-2 sm:basis-auto">
                  <button type="button" disabled={startingRecipeId !== null} onClick={() => start(plan)}
                    className="min-h-10 flex-1 rounded-lg border border-green-500 bg-green-700 px-4 text-sm font-semibold hover:bg-green-600 disabled:opacity-50 sm:flex-none">
                    {isStarting ? t("Checking inventory...") : t("Start batch")}
                  </button>
                  <ExpandArrowButton expanded={isOpen} label={name} controls={`planned-brew-${plan.id}`} onClick={() => setOpened(isOpen ? null : plan.id)}
                    expandedAriaLabel={`${t("Hide details")}: ${name}`} collapsedAriaLabel={`${t("Show details")}: ${name}`} />
                </div>
              </div>
              {error && <p role="alert" className="mt-3 text-sm text-red-200">{error}</p>}
              {choosing?.id === plan.id && (
                <div className="mt-3 flex flex-col gap-2 rounded-xl border border-white/10 bg-black/25 p-3 sm:flex-row">
                  <select
                    aria-label={t("Select an empty vessel for {recipe}").replace("{recipe}", () => name)}
                    value={choosing.vesselId}
                    onChange={(event) => setChoosing({ id: plan.id, vesselId: event.target.value })}
                    className="min-w-0 flex-1 rounded border border-white/20 bg-zinc-900 p-2.5"
                  >
                    <option value="">{emptyVessels.length ? t("Select an empty vessel") : t("No empty vessels available")}</option>
                    <VesselOptions vessels={emptyVessels} plans={plans} planId={plan.id} />
                  </select>
                  <button type="button" disabled={!choosing.vesselId || startingRecipeId !== null} onClick={() => onStart(plan, choosing.vesselId)}
                    className="rounded-lg border border-green-500 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-50">
                    {isStarting ? t("Checking inventory...") : t("Continue")}
                  </button>
                  <button type="button" onClick={() => setChoosing(null)} className={BUTTON}>{t("Cancel")}</button>
                </div>
              )}
              {isOpen && (
                <div id={`planned-brew-${plan.id}`} className="mt-3 space-y-4 rounded-xl border border-white/10 bg-black/25 p-4">
                  {planStock && <PlanStockSummary stock={planStock} />}
                  <div className="flex flex-wrap gap-2">
                    {isPremium && missing > 0 && (
                      <button type="button" disabled={Boolean(listed[plan.id])} onClick={() => void addMissing(plan)} className={BUTTON}>
                        {listed[plan.id] === "done" ? `✓ ${t("On your shopping list")}` : listed[plan.id] ? t("Adding…") : t("Add missing to shopping list")}
                      </button>
                    )}
                    <PrintLink kind="recipe" id={plan.recipe_id} sheet="brew-day" volume={plan.volume_l} className={BUTTON} />
                    <button type="button" onClick={() => onChange(plan)} className={BUTTON}>{t("Change")}</button>
                    <button type="button" onClick={() => setToDelete(plan)} className={BUTTON}>{t("Delete")}</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={toDelete !== null}
        title={t("Delete this planned brew?")}
        message={t("The recipe is kept, and reserved ingredients become available again.")}
        confirmLabel={t("Delete")}
        onConfirm={deletePlan}
        onCancel={() => setToDelete(null)}
      />
    </section>
  );
}
