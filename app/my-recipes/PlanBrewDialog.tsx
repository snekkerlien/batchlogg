"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import DatePickerInput from "@/app/components/DatePickerInput";
import { UnitInput, UnitSymbol } from "@/app/components/Units";
import { allocatePlans, isCalendarDate, type PlannedBrew, type StockItem } from "@/lib/brewing/plannedBrews";
import { PLANNED_BREW_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import PlanStockSummary from "./PlanStockSummary";
import VesselOptions from "./VesselOptions";

const FIELD = "w-full rounded border border-white/20 bg-black/40 p-3 focus:border-green-400 focus:outline-none";

export function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function PlanBrewDialog({ recipe, plan, plans, items, vessels, onSaved, onClose }: {
  recipe: NonNullable<PlannedBrew["recipe"]>;
  /** The plan to change, or null for a new one. */
  plan: PlannedBrew | null;
  plans: PlannedBrew[];
  items: StockItem[] | null;
  vessels: { id: string; nummer: number }[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(plan?.planned_date ?? localDate(1));
  const [volume, setVolume] = useState(String(plan?.volume_l ?? recipe.volume ?? ""));
  const [vesselId, setVesselId] = useState(plan?.kar_id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [upgrade, setUpgrade] = useState(false);
  const today = localDate();

  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [saving, onClose]);

  // What this brew would get, next to the others that are planned.
  const stock = useMemo(() => {
    if (!items || !isCalendarDate(date) || !(Number(volume) > 0)) return null;
    const draft: PlannedBrew = {
      id: plan?.id ?? "new",
      recipe_id: recipe.id,
      planned_date: date,
      volume_l: Number(volume),
      kar_id: null,
      created_at: plan?.created_at ?? new Date().toISOString(),
      recipe,
    };
    return allocatePlans([...plans.filter((other) => other.id !== draft.id), draft], items).stock.get(draft.id) ?? null;
  }, [items, date, volume, plan, plans, recipe]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setUpgrade(false);
    try {
      const response = await fetch("/api/planned-brews", {
        method: plan ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(plan ? { id: plan.id } : { recipeId: recipe.id }),
          date,
          volume: Number(volume),
          vesselId: vesselId || null,
        }),
      });
      const result: { error?: string; upgradeUrl?: string } = await response.json();
      if (!response.ok) {
        setUpgrade(Boolean(result.upgradeUrl));
        throw new Error(translateApiError(result.error ?? "Could not save the planned brew.", t, PLANNED_BREW_ERROR_KEYS));
      }
      await onSaved();
      onClose();
    } catch (saveError) {
      console.error("Could not save the planned brew", saveError);
      setError(saveError instanceof Error ? saveError.message : t("Could not save the planned brew."));
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/70 px-4 py-8">
      <form
        onSubmit={save}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-brew-title"
        aria-busy={saving}
        className="mx-auto w-full max-w-md space-y-4 rounded-xl border border-white/15 bg-zinc-900 p-6 text-white shadow-2xl"
      >
        <h2 id="plan-brew-title" className="break-words text-xl font-bold">
          {t("Plan brew")}: {recipe.name || t("Unnamed recipe")}
        </h2>
        <div className="space-y-1.5">
          <label htmlFor="plan-brew-date" className="block text-sm font-semibold">{t("Date")}</label>
          <DatePickerInput
            id="plan-brew-date"
            type="date"
            required
            min={plan && plan.planned_date < today ? plan.planned_date : today}
            value={date}
            onValueChange={setDate}
            className={FIELD}
          />
        </div>
        <label className="block space-y-1.5">
          <span className="block text-sm font-semibold">{t("Volume")} (<UnitSymbol kind="volume" />)</span>
          <UnitInput kind="volume" required min={0.1} value={volume} onValueChange={setVolume} className={FIELD} />
          {Number(recipe.volume) > 0 && Number(volume) > 0 && Number(volume) !== Number(recipe.volume) && (
            <span className="block text-xs leading-5 text-white/60">
              {t("The ingredients follow the volume. Additives and yeast keep the amounts in the recipe.")}
            </span>
          )}
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-semibold">{t("Vessel (optional)")}</span>
          <select value={vesselId} onChange={(event) => setVesselId(event.target.value)} className={`${FIELD} bg-zinc-900`}>
            <option value="">{t("Decide later")}</option>
            <VesselOptions vessels={vessels} plans={plans} planId={plan?.id} />
          </select>
        </label>
        {stock && (stock.needs.length > 0 || stock.unclear.length > 0) && (
          <div aria-live="polite" className="rounded-lg border border-white/10 bg-white/5 p-3">
            <PlanStockSummary stock={stock} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-200">
            {error} {upgrade && <Link href="/premium" className="font-semibold underline">{t("View Premium")}</Link>}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" disabled={saving} onClick={onClose} className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20 disabled:opacity-50">
            {t("Cancel")}
          </button>
          <button type="submit" disabled={saving} className="rounded-lg border border-green-500 bg-green-700 px-4 py-2 font-semibold hover:bg-green-600 disabled:opacity-50">
            {saving ? t("Saving…") : plan ? t("Save") : t("Plan brew")}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
