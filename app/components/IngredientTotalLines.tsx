"use client";

import { Qty } from "@/app/components/Units";
import { ingredientTotals } from "@/lib/brewing/ingredientTotals";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** How much malt or hops a recipe or batch uses in all. For hops also of each one that is added more than once. */
export default function IngredientTotalLines({ of, recipe }: {
  of: "malt" | "hops";
  recipe: { malts?: unknown; hops?: unknown; dry_hops?: unknown };
}) {
  const { t } = useTranslation();
  const { malt, hops, hopsByName } = ingredientTotals(recipe);
  const total = of === "malt" ? malt : hops;
  if (total === null) return null;
  return (
    <dl className="mt-2 space-y-1 border-x border-transparent px-3">
      <div className="flex justify-between gap-4 font-semibold text-white">
        <dt>{of === "malt" ? t("Total malt") : t("Total hops")}</dt>
        <dd className="shrink-0"><Qty kind={of === "malt" ? "kg" : "g"} value={total} /></dd>
      </div>
      {of === "hops" && hopsByName.map((hop) => (
        <div key={hop.name} className="flex justify-between gap-4 pl-3 text-white/70">
          <dt className="min-w-0 break-words">{hop.name}</dt><dd className="shrink-0"><Qty kind="g" value={hop.amount} /></dd>
        </div>
      ))}
    </dl>
  );
}
