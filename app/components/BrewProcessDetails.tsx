"use client";

import { useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { brewProcessGroups } from "@/lib/recipes/brewProcess";

/** The mash, fermentation and carbonation of a recipe or batch, when they are filled in. */
export default function BrewProcessDetails({ value }: { value: unknown }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  return brewProcessGroups(value, system, t).map((group) => (
    <div key={group.title}>
      <p className="mb-2 font-semibold text-white">{group.title}</p>
      <dl className="divide-y divide-white/10 rounded-lg border border-white/10">
        {group.rows.map((row) => (
          <div key={row.name} className="flex justify-between gap-4 px-3 py-2">
            <dt className="min-w-0 break-words">{row.name}{row.detail && <span className="text-white/55"> · {row.detail}</span>}</dt>
            <dd className="shrink-0 font-medium">{row.amount}</dd>
          </div>
        ))}
      </dl>
    </div>
  ));
}
