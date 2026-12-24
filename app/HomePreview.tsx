"use client";

import type { ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

export type WorkflowStep = "recipe" | "fermentation" | "packaging" | "tasting" | "improve";

const box = "rounded-lg border border-white/10 bg-black/20 p-3";

function Metrics({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-3 gap-2">
      {items.map((item) => (
        <div key={item.label} className={box}>
          <dt className="text-xs text-white/60">{item.label}</dt>
          <dd className="mt-0.5 font-semibold">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Rows({ title, items }: { title: string; items: { label: ReactNode; value: string; tone?: "good" | "warn" }[] }) {
  return (
    <>
      <h4 className="mb-2 mt-4 text-sm font-semibold">{title}</h4>
      <ul className="divide-y divide-white/10 rounded-lg border border-white/10 text-sm">
        {items.map((item, index) => (
          <li key={index} className="flex justify-between gap-3 px-3 py-2">
            <span>{item.label}</span>
            <span className={`shrink-0 ${item.tone === "good" ? "text-green-300" : item.tone === "warn" ? "text-amber-300" : "text-white/60"}`}>
              {item.value}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function RecipePreview() {
  const { t } = useTranslation();
  const ingredients = [
    { name: t("Pale malt"), amount: "4.5 kg" },
    { name: t("Munich malt"), amount: "0.5 kg" },
    { name: "Citra", amount: "60 g", buy: "30 g" },
    { name: t("Ale yeast"), amount: "11 g" },
  ];
  return (
    <>
      <Metrics items={[
        { label: t("Original gravity"), value: "1.052" },
        { label: t("Final gravity"), value: "1.012" },
        { label: t("ABV"), value: "5.3%" },
      ]} />
      <Rows title={t("Ingredients")} items={ingredients.map(({ name, amount, buy }) => ({
        label: <>{name}<span className="text-white/60"> · {amount}</span></>,
        value: buy ? t("Buy {amount}").replace("{amount}", buy) : t("In stock"),
        tone: buy ? "warn" : "good",
      }))} />
    </>
  );
}

function FermentationPreview() {
  const { t } = useTranslation();
  return (
    <>
      <div className={box}>
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold">{t("Gravity & temperature")}</h4>
          <span className="shrink-0 text-xs text-white/60">{t("Day {day}").replace("{day}", "9")}</span>
        </div>
        <svg viewBox="0 0 340 145" className="mt-2 w-full" fontSize="11">
          <path d="M8 20h324M8 55h324M8 90h324M8 138h324" stroke="rgb(255 255 255 / 12%)" />
          <path d="M8 20C40 22 58 34 86 52S140 78 180 83 280 88 326 88" fill="none" stroke="#86efac" strokeWidth="2.5" />
          <circle cx="326" cy="88" r="4" fill="#86efac" />
          <path d="M8 126C50 124 70 114 110 116S200 122 240 114 300 112 326 112" fill="none" stroke="#fcd34d" strokeWidth="2" />
          <circle cx="326" cy="112" r="3.5" fill="#fcd34d" />
          <text x="8" y="14" fill="#86efac">1.052</text>
          <text x="332" y="80" fill="#86efac" textAnchor="end">1.011</text>
          <text x="332" y="106" fill="#fcd34d" textAnchor="end">20 °C</text>
        </svg>
      </div>
      <Rows title={t("Reminders")} items={[
        { label: t("Add dry hops"), value: t("Done"), tone: "good" },
        { label: t("Cold crash"), value: t("Tomorrow"), tone: "warn" },
        { label: t("Package the batch"), value: t("In 4 days") },
      ]} />
    </>
  );
}

function PackagingPreview() {
  const { t } = useTranslation();
  const kegs = [
    { name: "Pale Ale", status: t("On tap"), left: "14", percent: 74, pours: "28", low: false },
    { name: "Winter Stout", status: t("Almost empty"), left: "2", percent: 11, pours: "4", low: true },
  ];
  return (
    <>
      <div className="space-y-2">
        {kegs.map((keg) => (
          <div key={keg.name} className={box}>
            <div className="flex justify-between gap-2 font-semibold">
              <span>{keg.name}</span>
              <span className={keg.low ? "text-amber-300" : "text-green-300"}>{keg.status}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
              <span className={`block h-full rounded-full ${keg.low ? "bg-amber-300" : "bg-green-400"}`} style={{ width: `${keg.percent}%` }} />
            </div>
            <div className="mt-1.5 flex justify-between gap-2 text-xs text-white/60">
              <span>{t("{amount} L of 19 L left").replace("{amount}", keg.left)}</span>
              <span>{t("About {count} pours").replace("{count}", keg.pours)}</span>
            </div>
          </div>
        ))}
      </div>
      <Rows title={t("Also keeping an eye on")} items={[
        { label: t("CO₂ cylinder"), value: t("62% left") },
        { label: t("12 bottles, aging"), value: t("Taste on January 14") },
      ]} />
    </>
  );
}

function TastingPreview() {
  const { t } = useTranslation();
  const tastings = [
    {
      title: t("First pour"),
      date: t("December 20"),
      text: t("Bright citrus aroma and a clean finish. A little thin, so it could use more body."),
    },
    {
      title: t("Two weeks later"),
      date: t("January 3"),
      text: t("Rounder and softer. The hops have settled and the malt comes through."),
    },
  ];
  return (
    <>
      <div className="space-y-2">
        {tastings.map((tasting) => (
          <div key={tasting.title} className={box}>
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="font-semibold">{tasting.title}</h4>
              <span className="text-xs text-white/60">{tasting.date}</span>
            </div>
            <p className="mt-1 text-sm text-white/85">{tasting.text}</p>
          </div>
        ))}
      </div>
      <h4 className="mb-2 mt-4 text-sm font-semibold">{t("Batch results")}</h4>
      <Metrics items={[
        { label: t("Final gravity"), value: "1.011" },
        { label: t("ABV"), value: "5.4%" },
        { label: t("Fermented"), value: t("13 days") },
      ]} />
    </>
  );
}

function ImprovePreview() {
  const { t } = useTranslation();
  const rows = [
    { label: t("Mash temperature"), values: ["66 °C", "68 °C"] },
    { label: t("Final gravity"), values: ["1.011", "1.014"] },
    { label: t("ABV"), values: ["5.4%", "5.0%"] },
  ];
  return (
    <>
      <h4 className="mb-2 text-sm font-semibold">{t("Compare batches")}</h4>
      <div className="rounded-lg border border-white/10">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium text-white/60">Pale Ale</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-green-300">{t("First")}</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold text-green-300">{t("Second")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-white/10">
                <th scope="row" className="px-3 py-2 text-left font-normal">{row.label}</th>
                {row.values.map((value) => <td key={value} className="whitespace-nowrap px-3 py-2 text-right">{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={`mt-3 ${box}`}>
        <h4 className="text-xs text-white/60">{t("What changed")}</h4>
        <p className="mt-1 text-sm">{t("Mashed 2 °C warmer after the first tasting. More body, same hops. Keeping this one.")}</p>
      </div>
    </>
  );
}

export default function HomePreview({ step }: { step: WorkflowStep }) {
  const { t } = useTranslation();
  return (
    <div
      className="min-w-0 border-t border-white/10 bg-black/30 p-5 md:col-start-2 md:row-span-2 md:row-start-1 md:border-l md:border-t-0 md:p-6"
      aria-hidden="true"
    >
      <div className="mb-3.5 flex justify-between border-b border-white/10 pb-3 text-xs text-white/60">
        <span>{t("Example batch")}</span>
        <span>Batchlogg</span>
      </div>
      {step === "recipe" && <RecipePreview />}
      {step === "fermentation" && <FermentationPreview />}
      {step === "packaging" && <PackagingPreview />}
      {step === "tasting" && <TastingPreview />}
      {step === "improve" && <ImprovePreview />}
    </div>
  );
}
