"use client";

import { useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import FormField from "@/app/components/FormField";
import {
  INVENTORY_CATEGORIES,
  getInventoryItemCategory,
  getInventorySubcategoryOptions,
  INVENTORY_BOTTLE_TYPES,
  LEGACY_CATEGORY_ALIASES,
  SNUS_CATEGORIES,
} from "@/lib/inventory/categories";
import { availableStock } from "@/lib/inventory/dryHopStock";
import { readStock } from "@/lib/inventory/stockMath";
import { useTranslation } from "@/lib/i18n/useTranslation";

function formatAmount(value: number) {
  return Math.round(value * 1000) / 1000;
}

export default function InventoryItem({
  item,
  profile,
  updateItem,
  deleteItem,
}: {
  item: any;
  profile: any;
  updateItem: (
    id: string,
    name: string,
    category: string,
    subcategory: string,
    amount: number,
    minimumAmount: number,
    bottleType: string
  ) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
}) {
  const { t, language } = useTranslation();
  const [editMode, setEditMode] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(
    () => getInventoryItemCategory(item.category, item.subcategory).category
  );
  const [subcategory, setSubcategory] = useState(
    () => getInventoryItemCategory(item.category, item.subcategory).subcategory
  );
  const [amount, setAmount] = useState(item.amount);
  const [minimumAmount, setMinimumAmount] = useState(item.minimum_amount ?? "");
  const [bottleType, setBottleType] = useState(item.bottle_type ?? "");
  const snusCategories = ["snus", "snusessens"];
  const visibleCategories: {
    id: string;
    label: string;
    subcategories: readonly string[];
  }[] = profile?.snus_is_true
    ? [
        ...INVENTORY_CATEGORIES,
        ...SNUS_CATEGORIES.map((id) => ({ id, label: id, subcategories: [] })),
      ]
    : [...INVENTORY_CATEGORIES];
  const categoryIsListed = visibleCategories.some(
    (itemCategory) => itemCategory.id === category
  );
  if (
    !categoryIsListed &&
    Object.prototype.hasOwnProperty.call(LEGACY_CATEGORY_ALIASES, category)
  ) {
    visibleCategories.push({
      id: category,
      label: category,
      subcategories: [],
    });
  }
  const selectedCategory = INVENTORY_CATEGORIES.find(
    (itemCategory) =>
      itemCategory.id ===
      (LEGACY_CATEGORY_ALIASES[category] ?? category)
  );
  const minimum = Number(item.minimum_amount);
  const current = Number(item.amount);
  const available = availableStock(item);
  const newStock = readStock(String(amount), current);
  const itemCategory = getInventoryItemCategory(item.category, item.subcategory);
  const translateInventoryLabel = (label: string) => {
    const labels = [
      ...INVENTORY_CATEGORIES.flatMap((itemCategory) => [
        itemCategory.label,
        ...itemCategory.subcategories,
      ]),
      ...INVENTORY_BOTTLE_TYPES,
      ...SNUS_CATEGORIES,
    ];
    return labels.includes(label as never) ? t(label) : label;
  };

  let status = "OK";
  let statusColor = "border-white/15 bg-white/5 text-white/70";

  if (current <= 0) {
    status = "Empty";
    statusColor = "border-red-400/40 bg-red-500/15 text-red-200";
  } else if (available <= minimum) {
    status = "Low";
    statusColor = "border-amber-300/40 bg-amber-300/15 text-amber-100";
  }

  function startEdit() {
    setName(item.name);
    setCategory(itemCategory.category);
    setSubcategory(itemCategory.subcategory);
    setAmount(item.amount);
    setMinimumAmount(item.minimum_amount ?? "");
    setBottleType(item.bottle_type ?? "");
    setEditError("");
    setEditMode(true);
  }

  function cancelEdit() {
    setEditMode(false);
    setName(item.name);
    setCategory(itemCategory.category);
    setSubcategory(itemCategory.subcategory);
    setAmount(item.amount);
    setMinimumAmount(item.minimum_amount ?? "");
    setBottleType(item.bottle_type ?? "");
    setEditError("");
  }

  async function confirmEdit() {
    if (!newStock || newStock.amount < 0) {
      setEditError(newStock ? t("You can’t remove more than you have in stock.") : t("Write an amount, or a sum such as 10+15, +15 or -5."));
      return;
    }
    setSaving(true);
    setEditError("");
    try {
      await updateItem(
        item.id,
        name,
        category,
        subcategory,
        newStock.amount,
        Number(minimumAmount),
        bottleType
      );
      setEditMode(false);
    } catch (error) {
      console.error("Could not update inventory item", error);
      setEditError(t("Could not update this item. Check the values and try again."));
    } finally {
      setSaving(false);
    }
  }

  async function deleteInventoryItemConfirmed() {
    try {
      await deleteItem(item.id);
      return true;
    } catch (error) {
      console.error("Could not delete inventory item", error);
      setDeleteError(t("Could not delete this item. Please try again."));
      return false;
    }
  }

  return (
    <div className="flex min-h-48 flex-col justify-between gap-3 rounded-xl border border-white/10 bg-zinc-900 p-4 shadow">
      <div>
        <div className="flex items-start gap-2">
          <h3 className="line-clamp-2 min-w-0 flex-1 text-base font-semibold leading-tight">
            {item.name}
          </h3>
          {profile?.snus_is_true && snusCategories.includes(item.category) && (
            <span className="rounded-md border border-purple-500 bg-purple-700 px-2 py-1 text-xs">
                    {t("Snus")}
            </span>
          )}
          {!editMode && (
            <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusColor}`}>
              {t(status)}
            </span>
          )}
        </div>
        <div className="mt-1 text-xs text-white/60">
          {itemCategory.subcategory
            ? `${translateInventoryLabel(INVENTORY_CATEGORIES.find((category) => category.id === itemCategory.category)?.label ?? itemCategory.category)} · ${translateInventoryLabel(itemCategory.subcategory)}`
              : translateInventoryLabel(INVENTORY_CATEGORIES.find((category) => category.id === itemCategory.category)?.label ?? itemCategory.category)}
        </div>
        {item.category === "hops" && (
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {item.alpha_acid != null && item.alpha_acid !== "" && (
              <span className="rounded-md border border-amber-300/20 bg-amber-300/10 px-2 py-1 text-amber-100">
                {Number(item.alpha_acid)}%
              </span>
            )}
            {item.hop_year != null && item.hop_year !== "" && (
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/70">
                {item.hop_year}
              </span>
            )}
          </div>
        )}
        {item.category === "malts" && item.ebc != null && item.ebc !== "" && (
          <div className="mt-2">
            <span className="rounded-md border border-orange-300/20 bg-orange-300/10 px-2 py-1 text-xs text-orange-100">
              EBC {Number(item.ebc).toFixed(0)}
            </span>
          </div>
        )}
        {item.bottle_type && (
          <div className="mt-2">
            <span className="rounded-md border border-blue-300/20 bg-blue-300/10 px-2 py-1 text-xs text-blue-100">
              {item.bottle_type}
            </span>
          </div>
        )}
      </div>

      {!editMode && (
        <div className="mt-1">
          <p className="text-2xl font-bold leading-tight tabular-nums">
            {item.amount} {item.unit}{" "}
            <span className="text-sm font-normal text-white/60">{t("in stock")}</span>
          </p>
          {item.reserved && (
            <>
              <div aria-hidden="true" className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-white/10">
                <div className="bg-green-500" style={{ width: `${current > 0 ? (available / current) * 100 : 0}%` }} />
                <div className="flex-1 bg-green-800" />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm tabular-nums">
                {[
                  { text: t("{amount} available"), amount: available, color: "bg-green-500" },
                  { text: t("{amount} reserved"), amount: item.reserved.amount, color: "bg-green-800" },
                ].map(({ text, amount, color }) => (
                  <span key={color} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${color}`} />
                    {text.replace("{amount}", `${formatAmount(amount)} ${item.unit}`)}
                  </span>
                ))}
              </div>
              {item.reserved.batches.length > 0 && (
                <p className="mt-2 break-words text-xs leading-5 text-white/60">
                  {t("Dry hops for")}{" "}
                  <span className="font-medium text-white/85">
                    {item.reserved.batches.map((batch: { name: string | null }) => batch.name || t("Unnamed batch")).join(", ")}
                  </span>
                </p>
              )}
              {item.reserved.plans && (
                <p className="mt-2 break-words text-xs leading-5 text-white/60">
                  {t("Planned:")}{" "}
                  <span className="font-medium text-white/85">
                    {item.reserved.plans.map((plan: { name: string | null; date: string }) =>
                      `${plan.name || t("Unnamed recipe")}, ${new Date(`${plan.date}T12:00:00`).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB", { day: "numeric", month: "short" })}`
                    ).join(" · ")}
                  </span>
                </p>
              )}
            </>
          )}
        </div>
      )}

      {editMode && (
        <div aria-busy={saving} className="mt-1 flex flex-col gap-3">
          <FormField id={`inventory-edit-${item.id}-name`} label={t("Name")} required>
            <input
              id={`inventory-edit-${item.id}-name`}
              required
              disabled={saving}
              className="w-full rounded border border-white/20 bg-black/40 p-2 text-base focus:border-green-400 focus:outline-none"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </FormField>
          <FormField id={`inventory-edit-${item.id}-category`} label={t("Category")}>
            <select
              id={`inventory-edit-${item.id}-category`}
              disabled={saving}
              className="w-full rounded border border-white/20 bg-black/40 p-2 text-base focus:border-green-400 focus:outline-none"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                setSubcategory("");
                setBottleType("");
              }}
            >
              {visibleCategories.map((itemCategory) => (
                <option key={itemCategory.id} value={itemCategory.id}>
                  {translateInventoryLabel(itemCategory.label)}
                </option>
              ))}
            </select>
          </FormField>
          {selectedCategory && selectedCategory.subcategories.length > 0 && (
            <FormField id={`inventory-edit-${item.id}-subcategory`} label={t("Subcategory")}>
              <select
                id={`inventory-edit-${item.id}-subcategory`}
                disabled={saving}
                className="w-full rounded border border-white/20 bg-black/40 p-2 text-base focus:border-green-400 focus:outline-none"
                value={subcategory}
                onChange={(event) => {
                  setSubcategory(event.target.value);
                  setBottleType("");
                }}
              >
                <option value="">{t("Choose a subcategory")}</option>
                {getInventorySubcategoryOptions(selectedCategory.id).map((option) => (
                  <option key={option.value} value={option.value}>
                    {translateInventoryLabel(option.label)}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {category === "packaging" && subcategory === "Bottles" && (
            <FormField id={`inventory-edit-${item.id}-bottle-type`} label={t("Bottle type")} required>
              <select
                id={`inventory-edit-${item.id}-bottle-type`}
                required
                disabled={saving}
                className="w-full rounded border border-white/20 bg-black/40 p-2 text-base focus:border-green-400 focus:outline-none"
                value={bottleType}
                onChange={(event) => setBottleType(event.target.value)}
              >
                <option value="">{t("Choose a bottle type")}</option>
                {INVENTORY_BOTTLE_TYPES.map((type) => (
                  <option key={type} value={type}>{translateInventoryLabel(type)}</option>
                ))}
              </select>
            </FormField>
          )}
          <FormField
            id={`inventory-edit-${item.id}-amount`}
            label={t("Current stock")}
            hint={t("The amount you physically have. You can also write a sum: +15 adds, -5 removes, and 10+15 becomes 25.")}
          >
            <input
              id={`inventory-edit-${item.id}-amount`}
              type="text"
              autoComplete="off"
              disabled={saving}
              className="w-full rounded border border-white/20 bg-black/40 p-2 text-base focus:border-green-400 focus:outline-none"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void confirmEdit();
              }}
            />
          </FormField>
          {newStock?.isSum && (
            <p role="status" className={`-mt-1.5 text-sm font-semibold tabular-nums ${newStock.amount < 0 ? "text-amber-200" : "text-green-300"}`}>
              {t("New stock: {amount}").replace("{amount}", `${newStock.amount} ${item.unit}`)}
            </p>
          )}
          <FormField id={`inventory-edit-${item.id}-minimum`} label={t("Minimum amount")}>
            <input
              id={`inventory-edit-${item.id}-minimum`}
              type="number"
              min="0"
              step="any"
              disabled={saving}
              className="w-full rounded border border-white/20 bg-black/40 p-2 text-base focus:border-green-400 focus:outline-none"
              value={minimumAmount}
              onChange={(event) => setMinimumAmount(event.target.value)}
            />
          </FormField>
          {editError && (
            <p id={`inventory-edit-${item.id}-error`} role="alert" className="text-sm text-amber-300">
              {editError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={confirmEdit}
              disabled={saving}
              className="rounded border border-green-500 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600"
            >
              {saving ? t("Saving…") : t("Confirm")}
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              disabled={saving}
              className="rounded border border-zinc-500 bg-zinc-700 px-4 py-2 text-sm font-semibold hover:bg-zinc-600"
            >
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}

      {!editMode && (
        <div className="flex justify-end gap-3 border-t border-white/10 pt-2">
          <button
            onClick={startEdit}
            className="rounded border border-green-500 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600"
          >
            {t("Update")}
          </button>
          <button
            onClick={() => setConfirmDelete(true)}
            type="button"
            className="rounded border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
          >
            {t("Delete")}
          </button>
        </div>
      )}
      {deleteError && (
        <p role="alert" className="text-sm text-amber-300">
          {deleteError}
        </p>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={t("Delete inventory item?")}
        message={`${t("Delete")} "${item.name}" ${t("from your inventory? This action cannot be undone.")}`}
        confirmLabel={t("Delete item")}
        onConfirm={deleteInventoryItemConfirmed}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
