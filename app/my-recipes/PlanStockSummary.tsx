"use client";

import type { PlanStock } from "@/lib/brewing/plannedBrews";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** What a planned brew has reserved, and what is missing. */
export default function PlanStockSummary({ stock }: { stock: PlanStock }) {
  const { t } = useTranslation();
  const missing = stock.needs.filter((need) => need.missing > 0);
  return (
    <div className="space-y-1.5 text-sm leading-6">
      {missing.length > 0 ? (
        <>
          <p className="font-semibold text-amber-100">{t("Missing from your inventory")}</p>
          <ul className="flex flex-wrap gap-2">
            {missing.map((need) => (
              <li key={`${need.name}|${need.unit}`} className="break-words rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-0.5">
                {need.name} <span className="whitespace-nowrap tabular-nums text-white/70">{need.missing} {need.unit}</span>
              </li>
            ))}
          </ul>
        </>
      ) : stock.needs.length > 0 ? (
        <p className="text-green-200">✓ {t("Everything is reserved in your inventory.")}</p>
      ) : null}
      {stock.unclear.length > 0 && (
        <p className="break-words text-white/60">
          {t("Check yourself:")} {stock.unclear.join(", ")}
        </p>
      )}
    </div>
  );
}
