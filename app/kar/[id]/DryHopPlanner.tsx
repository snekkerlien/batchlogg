"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import DatePickerInput from "@/app/components/DatePickerInput";
import { Qty } from "@/app/components/Units";
import {
  buildDryHopSchedule,
  isCalendarDate,
  parseAddedDryHops,
  parseDryHops,
} from "@/lib/brewing/dryHopSchedule";
import { DEFAULT_COLD_CRASH_DAYS, resolveColdCrash } from "@/lib/brewing/coldCrash";
import { parseDryHopStock, type DryHopStock } from "@/lib/inventory/dryHopStock";
import { translateBatchError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { ColdCrashCheckbox, useColdCrash, type ColdCrashChanges } from "./ColdCrash";

const dayLabelClass = "text-xs font-medium uppercase tracking-wide text-white/50";

type DryHopChanges = {
  dry_hop_startdate?: string | null;
  dry_hops_added?: Record<string, string>;
  dry_hop_stock?: DryHopStock | null;
};

type Props = {
  batch: {
    id: string | number;
    type: string;
    startdato?: string | null;
    dry_hops?: unknown;
    dry_hop_startdate?: string | null;
    dry_hops_added?: unknown;
    dry_hop_stock?: unknown;
    cold_crash?: unknown;
  };
  ownsBatch: boolean;
  // False when the page shows the cold crash card as well.
  showColdCrash: boolean;
  onChange: (changes: DryHopChanges | ColdCrashChanges) => void;
};

function localDateKey(timestamp: string) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function DryHopPlanner({ batch, ownsBatch, showColdCrash, onChange }: Props) {
  const { t, language } = useTranslation();
  const saved = batch.dry_hop_startdate?.slice(0, 10) ?? "";
  const [startDate, setStartDate] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const coldCrash = useColdCrash(batch.id, onChange);
  useEffect(() => {
    setStartDate(saved);
    setError("");
  }, [batch.id, saved]);

  const hops = parseDryHops(batch.type, batch.dry_hops);
  if (hops.length === 0) return null;
  const hasDate = isCalendarDate(startDate);
  // Without a start date only the order matters, so any date will do.
  const schedule = buildDryHopSchedule(hops, hasDate ? startDate : "2000-01-01");
  const added = parseAddedDryHops(batch.dry_hops_added);
  const stock = parseDryHopStock(batch.dry_hop_stock) ?? {};
  const addedCount = hops.filter((hop) => added[hop.key]).length;

  const crash = resolveColdCrash({
    ...batch,
    dry_hop_startdate: hasDate ? startDate : null,
  });

  function formatDate(date: string) {
    return new Date(`${date}T12:00:00`).toLocaleDateString(language === "nb" ? "nb-NO" : undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }

  async function save(body: { startDate: string | null } | { hopKey: string; added: boolean }) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/batches/${encodeURIComponent(String(batch.id))}/dry-hopping`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        }
      );
      const result: DryHopChanges & { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the dry-hop schedule");
      if (result.dry_hop_startdate === null) setStartDate("");
      onChange(result);
    } catch (saveError) {
      console.error("Could not save the dry-hop schedule", saveError);
      setError(
        translateBatchError(
          saveError instanceof Error ? saveError.message : "Could not save the dry-hop schedule",
          t
        )
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="dry-hopping-heading"
      className="mb-5 mt-5 rounded-xl border border-white/10 bg-white/[0.04] p-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="dry-hopping-heading" className="text-lg font-semibold text-green-300">
          {t("Dry hopping")}
        </h3>
        <p
          aria-live="polite"
          className={`shrink-0 text-sm font-medium ${addedCount === hops.length ? "text-green-300" : "text-white/60"}`}
        >
          {t("{added} of {total} added")
            .replace("{added}", String(addedCount))
            .replace("{total}", String(hops.length))}
        </p>
      </div>
      <div aria-hidden="true" className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-green-500 transition-[width] duration-300"
          style={{ width: `${(addedCount / hops.length) * 100}%` }}
        />
      </div>
      <p className="mt-3 text-sm leading-5 text-white/60">
        {t("Choose when to add the first dry hops and check off each hop as you add it. The hops with the longest contact time go in first, and the rest are timed so they all finish on the same day.")}
      </p>
      {ownsBatch && hops.some((hop) => stock[hop.key]) && (
        <p className="mt-2 text-sm leading-5 text-white/60">
          {t("The dry hops are reserved in your inventory. They are subtracted when you check them off.")}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3 rounded-lg border border-white/10 bg-black/20 p-3 sm:p-4">
        <label className="flex w-full min-w-0 flex-col gap-2 sm:w-auto">
          <span className="text-xs font-medium uppercase tracking-wide text-white/50">
            {t("Start dry hopping")}
          </span>
          <DatePickerInput
            type="date"
            min={batch.startdato?.slice(0, 10)}
            value={startDate}
            onValueChange={setStartDate}
            className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-white"
          />
        </label>
        {hasDate && startDate !== saved && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save({ startDate })}
            className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-60"
          >
            {saving ? t("Saving…") : saved ? t("Update calendar") : t("Add to calendar")}
          </button>
        )}
        {saved && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save({ startDate: null })}
            className="min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-60"
          >
            {t("Remove from calendar")}
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
      <ol className="mt-5 space-y-5">
        {schedule.days.map((day) => (
          <li key={day.date}>
            <p className={dayLabelClass}>
              {hasDate ? (
                <time dateTime={day.date}>{formatDate(day.date)}</time>
              ) : (
                <>{t("Day")} {day.offset + 1}</>
              )}
            </p>
            <ul className="mt-2 space-y-2">
              {day.hops.map((hop) => {
                const addedAt = added[hop.key];
                const reserved = stock[hop.key];
                return (
                  <li key={hop.key}>
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 transition-colors ${
                        addedAt
                          ? "border-green-400/25 bg-green-400/[0.07]"
                          : "border-white/10 bg-black/20 hover:border-white/20 hover:bg-white/[0.06]"
                      }`}
                    >
                      <span className="relative h-6 w-6 shrink-0">
                        <input
                          type="checkbox"
                          checked={Boolean(addedAt)}
                          disabled={saving}
                          onChange={(event) =>
                            void save({ hopKey: hop.key, added: event.target.checked })
                          }
                          className="peer h-6 w-6 cursor-pointer appearance-none rounded-md border border-white/30 bg-black/40 transition-colors checked:border-green-500 checked:bg-green-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-400"
                        />
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="pointer-events-none absolute left-1 top-1 h-4 w-4 text-white opacity-0 peer-checked:opacity-100"
                        >
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block break-words font-semibold ${
                            addedAt ? "text-white/50 line-through" : "text-white"
                          }`}
                        >
                          {hop.name}
                        </span>
                        <span className="mt-0.5 block text-sm text-white/60">
                          {hop.contactDays === null
                            ? t("Contact time not specified")
                            : `${hop.contactDays} ${t("days contact")}`}
                        </span>
                        {reserved && !addedAt && (
                          <span className="mt-0.5 block text-sm text-white/60">{t("Reserved in inventory")}</span>
                        )}
                        {addedAt && (
                          <span className="mt-0.5 block text-sm text-green-300">
                            {t("Added {date}").replace("{date}", formatDate(localDateKey(addedAt)))}
                            {reserved?.used !== undefined &&
                              ` · ${t("{amount} taken from inventory").replace("{amount}", `${reserved.used} ${reserved.unit ?? ""}`.trim())}`}
                          </span>
                        )}
                      </span>
                      {hop.amount !== null && (
                        <span className={`shrink-0 font-semibold ${addedAt ? "text-white/50" : "text-white"}`}>
                          <Qty kind="g" value={hop.amount} />
                        </span>
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
        {hasDate && schedule.endDate && (
          <li className="border-t border-white/10 pt-4">
            <p className={dayLabelClass}>
              <time dateTime={schedule.endDate}>{formatDate(schedule.endDate)}</time>
            </p>
            <p className="mt-1 font-semibold text-white">{t("Dry hopping done")}</p>
          </li>
        )}
      </ol>
      {showColdCrash && !crash?.doneDate && (crash || schedule.endDate) && (
        <div id="cold-crash" className="mt-5 scroll-mt-6 rounded-lg border border-white/10 bg-black/20 p-4">
          <ColdCrashCheckbox
            checked={crash !== null}
            disabled={coldCrash.saving}
            description={
              crash?.startDate && crash.endDate
                ? `${formatDate(crash.startDate)} – ${formatDate(crash.endDate)} · ${t("Check that the gravity is stable first.")}`
                : t("Starts the day dry hopping is done and moves with the dry hop dates.")
            }
            onChange={(checked) =>
              void coldCrash.save({
                plan: checked
                  ? { startDate: null, days: DEFAULT_COLD_CRASH_DAYS, temperature: null }
                  : null,
              })
            }
          />
          {coldCrash.error && (
            <p role="alert" className="mt-3 text-sm text-amber-300">{coldCrash.error}</p>
          )}
        </div>
      )}
      {saved && startDate === saved && (
        <p role="status" className="mt-4 text-sm text-white/60">
          {ownsBatch ? (
            <>
              {t("These dates are in your brew calendar.")}{" "}
              <Link href="/calendar" className="font-semibold text-amber-200 underline underline-offset-4">
                {t("Open calendar")}
              </Link>
            </>
          ) : (
            t("These dates are in the batch owner's brew calendar.")
          )}
        </p>
      )}
    </section>
  );
}
