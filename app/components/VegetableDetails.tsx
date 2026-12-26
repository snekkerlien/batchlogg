"use client";

import { useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { vegetableIngredients, vegetablePlan } from "@/lib/recipes/vegetables";

/** What to weigh for a vegetable recipe or batch, and how it is fermented. */
export default function VegetableDetails({ recipe }: { recipe: { ingredients?: unknown; brew_process?: unknown } }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  return (
    <>
      <ul className="divide-y divide-white/10 rounded-lg border border-white/10">
        {vegetableIngredients(recipe, system, t).map((row, index) => (
          <li key={index} className="flex justify-between gap-4 px-3 py-2">
            <span className="min-w-0 break-words">{row.name}{row.detail && <span className="text-white/55"> · {row.detail}</span>}</span>
            <span className="shrink-0 font-medium">{row.amount}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {vegetablePlan(recipe, system, t).map(([label, value]) => (
          <div key={label} className="rounded-lg border border-white/10 bg-black/20 p-3">
            <dt className="text-xs font-medium uppercase tracking-wide text-white/50">{label}</dt>
            <dd className="mt-1 font-semibold text-white">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
