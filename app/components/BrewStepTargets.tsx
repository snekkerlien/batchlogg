"use client";

import { useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { brewStepTargets } from "@/lib/recipes/brewProcess";

/** What the recipe says about one step of the brew day. */
export default function BrewStepTargets({ process, stepId }: { process: unknown; stepId: string }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  const targets = brewStepTargets(process, stepId, system, t);
  if (targets.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t("Target")}>
      {targets.map((target, index) => (
        <li key={index} className="rounded-md border border-green-300/25 bg-green-300/10 px-2 py-0.5 text-sm font-semibold tabular-nums text-green-100">{target}</li>
      ))}
    </ul>
  );
}
