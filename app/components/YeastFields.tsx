"use client";

import { useContext, useRef, useState } from "react";
import { BatchInventoryContext, InventoryIngredientSelect } from "@/app/components/InventoryUsageFields";
import { MAX_YEAST_PACKAGES } from "@/lib/brewing/yeastPackageCount";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { joinYeastNames, MAX_YEASTS, readYeasts, totalYeastPackages, yeastSelectionKey } from "@/lib/recipes/yeasts";

const INPUT = "w-full min-w-0 rounded border border-white/20 bg-black/40 p-3";

type Row = { id: number; name: string; count: string };

/** One or more yeasts, each with its number of packages. In a new batch they are picked from the inventory. */
export default function YeastFields({ recipe, label, placeholder, required = false }: {
  recipe?: { yeast?: unknown; yeast_package_count?: unknown; yeasts?: unknown } | Record<string, unknown> | null;
  label?: string;
  placeholder?: string;
  required?: boolean;
}) {
  const { t } = useTranslation();
  const inventory = useContext(BatchInventoryContext);
  const nextId = useRef(1);
  const [rows, setRows] = useState<Row[]>(() => {
    const saved = readYeasts(recipe ?? {}).map(({ name, count }) => ({ id: nextId.current++, name, count: count?.toString() ?? "" }));
    // The number of packages can be saved without a name.
    return saved.length ? saved : [{ id: 0, name: "", count: recipe?.yeast_package_count?.toString() ?? "" }];
  });
  const yeasts = rows.map(({ name, count }) => ({ name: name.trim(), count: count ? Number(count) : null }));
  const names = joinYeastNames(yeasts);
  const total = names ? totalYeastPackages(yeasts) : yeasts[0].count;

  function change(id: number, changes: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...changes } : row)));
  }

  function remove(index: number) {
    // The chosen inventory items follow the order of the rows.
    if (inventory) {
      for (let position = index; position < rows.length; position++) {
        inventory.setSelection(yeastSelectionKey(position), inventory.selections[yeastSelectionKey(position + 1)] ?? "");
      }
    }
    setRows((current) => current.filter((_, position) => position !== index));
  }

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 font-semibold">{label ?? t("Yeast strain")}{required && <span aria-hidden="true"> *</span>}</legend>
      <div className="space-y-2">
        {rows.map((row, index) => {
          const number = rows.length > 1 ? ` ${index + 1}` : "";
          return (
            <div key={row.id} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                {inventory ? (
                  <InventoryIngredientSelect
                    selectionKey={yeastSelectionKey(index)}
                    trackAmount
                    defaultAmount={row.count}
                    defaultAmountUnit="pcs"
                    value={row.name}
                    onChange={(name) => change(row.id, { name })}
                    placeholder={t("Yeast strain")}
                    category="yeast"
                    className={INPUT}
                  />
                ) : (
                  <input
                    aria-label={`${t("Yeast strain")}${number}`}
                    value={row.name}
                    onChange={(event) => change(row.id, { name: event.target.value })}
                    placeholder={placeholder}
                    required={required && index === 0}
                    maxLength={200}
                    className={INPUT}
                  />
                )}
              </div>
              <input
                type="number"
                min="1"
                max={MAX_YEAST_PACKAGES}
                step="1"
                aria-label={`${t("Yeast package count")}${number}`}
                placeholder={t("Number of packages")}
                value={row.count}
                onChange={(event) => change(row.id, { count: event.target.value })}
                className={`${INPUT} flex-1 sm:w-48 sm:flex-none`}
              />
              {rows.length > 1 && (
                <button type="button" onClick={() => remove(index)} aria-label={`${t("Remove")} ${row.name || `${t("Yeast")}${number}`}`}
                  className="min-h-[3.125rem] rounded-lg border border-white/20 bg-white/10 px-4 hover:bg-white/20">
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
      {rows.length < MAX_YEASTS && (
        <button type="button" onClick={() => setRows((current) => [...current, { id: nextId.current++, name: "", count: "" }])}
          className="mt-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm hover:bg-white/20">
          + {t("Add another yeast")}
        </button>
      )}
      <input type="hidden" name="yeast" value={names} />
      <input type="hidden" name="yeast_package_count" value={total ?? ""} />
      <input type="hidden" name="yeasts_json" value={JSON.stringify(yeasts)} />
    </fieldset>
  );
}
