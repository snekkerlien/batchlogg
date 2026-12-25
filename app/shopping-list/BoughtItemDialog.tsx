"use client";

import { type FormEvent, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import FormField from "@/app/components/FormField";
import { getInventorySubcategoryOptions, INVENTORY_BOTTLE_TYPES, INVENTORY_CATEGORIES } from "@/lib/inventory/categories";
import type { InventoryTarget, NewItemDetails } from "@/lib/inventory/boughtItem";
import { useTranslation } from "@/lib/i18n/useTranslation";

type StockItem = { id: string; name: string; unit: string };

export type BoughtItemQuestion = {
  name: string;
  amount: string;
  unit: string;
  itemId: string;
  details: NewItemDetails | null;
  /** It is already in the inventory, and only the amount or the place is changed. */
  changing: boolean;
};

const FIELD = "w-full rounded border border-white/20 bg-black/40 p-3 focus:border-green-400 focus:outline-none";

/** Asks what the shopping list doesn't know: how much was bought, and where it belongs. */
export default function BoughtItemDialog({ question, inventory, onSave, onOnlyCheck, onCancel }: {
  question: BoughtItemQuestion;
  inventory: StockItem[];
  onSave: (target: InventoryTarget) => Promise<void>;
  onOnlyCheck: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [itemId, setItemId] = useState(question.itemId);
  const [amount, setAmount] = useState(question.amount);
  const [unit, setUnit] = useState(question.unit);
  const [details, setDetails] = useState(question.details ?? {
    category: "", subcategory: "", alpha_acid: "", ebc: "", hop_year: "",
  });
  const [bottleType, setBottleType] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chosen = inventory.find((item) => item.id === itemId);
  const subcategories = getInventorySubcategoryOptions(details.category);
  const isBottle = details.category === "packaging" && details.subcategory === "Bottles";

  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel();
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [busy, onCancel]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("Could not update item."));
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bought = Number(amount.replace(",", "."));
    if (!(bought > 0)) {
      setError(t("Enter a valid amount."));
      return;
    }
    void run(() => onSave(chosen
      ? { itemId: chosen.id, amount: bought }
      : {
          amount: bought,
          newItem: { ...details, name: question.name, unit: unit.trim(), ...(isBottle ? { bottle_type: bottleType } : {}) },
        }));
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/70 px-4 py-8">
      <form
        onSubmit={save}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bought-item-title"
        aria-busy={busy}
        className="mx-auto w-full max-w-md space-y-4 rounded-xl border border-white/15 bg-zinc-900 p-6 text-white shadow-2xl"
      >
        <h2 id="bought-item-title" className="break-words text-xl font-bold">
          {t("Add {item} to your inventory").replace("{item}", () => question.name)}
        </h2>
        <FormField id="bought-item-target" label={t("Inventory item")}>
          <select id="bought-item-target" value={itemId} onChange={(event) => setItemId(event.target.value)} className={`${FIELD} bg-zinc-900`}>
            <option value="">{t("New item: {item}").replace("{item}", () => question.name)}</option>
            {inventory.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="bought-item-amount" label={t("Amount bought")} required>
            <input id="bought-item-amount" type="number" min="0" step="any" required autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} className={FIELD} />
          </FormField>
          <FormField id="bought-item-unit" label={t("Unit")} required={!chosen}>
            <input id="bought-item-unit" required maxLength={32} readOnly={Boolean(chosen)} placeholder="kg, g, L, pcs"
              value={chosen?.unit ?? unit} onChange={(event) => setUnit(event.target.value)} className={`${FIELD} read-only:text-white/60`} />
          </FormField>
        </div>
        {!chosen && (
          <>
            <FormField id="bought-item-category" label={t("Category")} required>
              <select id="bought-item-category" required value={details.category} className={`${FIELD} bg-zinc-900`}
                onChange={(event) => setDetails({ ...details, category: event.target.value, subcategory: "" })}>
                <option value="">{t("Choose a category")}</option>
                {INVENTORY_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{t(category.label)}</option>)}
              </select>
            </FormField>
            {subcategories.length > 0 && (
              <FormField id="bought-item-subcategory" label={t("Subcategory")}>
                <select id="bought-item-subcategory" value={details.subcategory} className={`${FIELD} bg-zinc-900`}
                  onChange={(event) => setDetails({ ...details, subcategory: event.target.value })}>
                  <option value="">{t("Choose a subcategory")}</option>
                  {subcategories.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
                </select>
              </FormField>
            )}
            {isBottle && (
              <FormField id="bought-item-bottle" label={t("Bottle type")} required>
                <select id="bought-item-bottle" required value={bottleType} onChange={(event) => setBottleType(event.target.value)} className={`${FIELD} bg-zinc-900`}>
                  <option value="">{t("Choose a bottle type")}</option>
                  {INVENTORY_BOTTLE_TYPES.map((type) => <option key={type} value={type}>{t(type)}</option>)}
                </select>
              </FormField>
            )}
            {details.category === "hops" && (
              <FormField id="bought-item-alpha" label={t("Alpha acid (%)")} required>
                <input id="bought-item-alpha" type="number" min="0.1" max="100" step="any" required value={details.alpha_acid}
                  onChange={(event) => setDetails({ ...details, alpha_acid: event.target.value })} className={FIELD} />
              </FormField>
            )}
            {details.category === "hops" && (
              <FormField id="bought-item-year" label={t("Harvest year")}>
                <input id="bought-item-year" type="number" min="1900" max="2200" step="1" value={details.hop_year}
                  onChange={(event) => setDetails({ ...details, hop_year: event.target.value })} className={FIELD} />
              </FormField>
            )}
            {details.category === "malts" && (
              <FormField id="bought-item-ebc" label={t("EBC")} required>
                <input id="bought-item-ebc" type="number" min="0" step="any" required value={details.ebc}
                  onChange={(event) => setDetails({ ...details, ebc: event.target.value })} className={FIELD} />
              </FormField>
            )}
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
        <div className="flex flex-col gap-3 pt-2 sm:flex-row-reverse sm:flex-wrap">
          <button type="submit" disabled={busy} className="rounded-lg border border-green-500 bg-green-700 px-4 py-2 font-semibold hover:bg-green-600 disabled:opacity-50">
            {busy ? t("Saving…") : question.changing ? t("Save") : t("Add to inventory")}
          </button>
          {!question.changing && (
            <button type="button" disabled={busy} onClick={() => void run(onOnlyCheck)} className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20 disabled:opacity-50">
              {t("Only check off")}
            </button>
          )}
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-lg px-4 py-2 font-semibold text-white/70 hover:bg-white/10 disabled:opacity-50">
            {t("Cancel")}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
