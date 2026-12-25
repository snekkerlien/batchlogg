"use client";

import PageLoading from "@/app/components/PageLoading";
import { Fragment, type FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BackButton from "@/app/components/BackButton";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import PageGuide from "@/app/components/PageGuide";
import PremiumPreview from "@/app/components/PremiumPreview";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { SHOPPING_LIST_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { isKnownRecipeType } from "@/lib/recipes/recipeTypes";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { loadAllRows } from "@/lib/supabase/loadAllRows";
import {
  getSavedRecipeShoppingRequirements,
  type InventoryItem,
} from "@/lib/inventory/recipeInventory";
import { canCombineShoppingItems, roundAmount, subtractInventory } from "@/lib/inventory/shoppingList";

type Recipe = Record<string, unknown> & {
  id: string;
  name: string;
  type: string;
};

type ShoppingItem = {
  id: string;
  recipe_id: string | null;
  name: string;
  amount: number;
  unit: string;
  is_checked: boolean;
};

type StockSplit = { inStock: number; toBuy: number };

const SUBTRACT_STORAGE_KEY = "batchlogg.shopping-subtract-inventory";

type ShoppingItemInput = Omit<ShoppingItem, "id" | "is_checked">;

const PREVIEW_RECIPES: Recipe[] = [
  {
    id: "sample-pale-ale",
    name: "Sunset Pale Ale",
    type: "Beer",
    malts: [{ name: "Maris Otter", amount: 4, unit: "kg" }],
    hops: [{ name: "Citra", amount: 25 }, { name: "Citra", amount: 35 }],
  },
  {
    id: "sample-porter",
    name: "Midnight Porter",
    type: "Beer",
    malts: [
      { name: "Maris Otter", amount: 4.5, unit: "kg" },
      { name: "Crisp Chocolate Malt", amount: 0.35, unit: "kg" },
    ],
    hops: [{ name: "East Kent Goldings", amount: 35 }],
  },
];

const PREVIEW_INVENTORY: InventoryItem[] = [
  { id: "sample-malt", name: "Maris Otter", amount: 3, unit: "kg", category: "malts", minimum_amount: 0, subcategory: null },
  { id: "sample-citra", name: "Citra", amount: 20, unit: "g", category: "hops", minimum_amount: 0, subcategory: null },
  { id: "sample-goldings", name: "East Kent Goldings", amount: 25, unit: "g", category: "hops", minimum_amount: 0, subcategory: null },
];

const PREVIEW_ITEMS: ShoppingItem[] = [
  { id: "sample-sanitizer", recipe_id: null, name: "Star San", amount: 1, unit: "", is_checked: false },
  { id: "sample-yeast", recipe_id: null, name: "SafAle US-05", amount: 1, unit: "", is_checked: true },
];

async function requestShoppingList(
  method: "POST" | "PATCH" | "DELETE",
  body?: Record<string, unknown>,
  id?: string,
  t?: (key: string) => string
) {
  const url = id ? `/api/shopping-list?id=${encodeURIComponent(id)}` : "/api/shopping-list";
  const response = await fetch(url, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result: {
    error?: string;
    items?: ShoppingItem[];
    deleted_ids?: string[];
  } = await response.json();
  if (!response.ok) {
    const message = result.error || "Shopping-list request failed";
    throw new Error(t && result.error ? translateApiError(message, t, SHOPPING_LIST_ERROR_KEYS) : t?.(message) || message);
  }
  return result;
}

export default function ShoppingListPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [accountItems, setAccountItems] = useState<ShoppingItem[]>([]);
  const [previewItems, setPreviewItems] = useState(PREVIEW_ITEMS);
  const [accountRecipes, setAccountRecipes] = useState<Recipe[]>([]);
  const [accountInventory, setAccountInventory] = useState<InventoryItem[]>([]);
  const [recipeId, setRecipeId] = useState("");
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newUnit, setNewUnit] = useState("");
  const [loading, setLoading] = useState(true);
  const [premiumRequired, setPremiumRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [subtractStock, setSubtractStock] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const items = premiumRequired ? previewItems : accountItems;
  const setItems = premiumRequired ? setPreviewItems : setAccountItems;
  const recipes = premiumRequired ? PREVIEW_RECIPES : accountRecipes;
  const inventory = premiumRequired ? PREVIEW_INVENTORY : accountInventory;

  function applyAddedShoppingItems(result: {
    items?: ShoppingItem[];
    deleted_ids?: string[];
  }) {
    const deletedIds = new Set(result.deleted_ids ?? []);
    setAccountItems((current) => {
      const next = current.filter((item) => !deletedIds.has(item.id));
      for (const addedItem of result.items ?? []) {
        const index = next.findIndex((item) => item.id === addedItem.id);
        if (index === -1) next.push(addedItem);
        else next[index] = addedItem;
      }
      return next;
    });
  }

  async function addItems(input: ShoppingItemInput | ShoppingItemInput[]) {
    if (!premiumRequired) {
      const body = Array.isArray(input) ? { items: input } : input;
      applyAddedShoppingItems(await requestShoppingList("POST", body, undefined, t));
      return;
    }

    let next = [...previewItems];
    for (const item of Array.isArray(input) ? input : [input]) {
      const matches = next.filter((entry) => !entry.is_checked && canCombineShoppingItems(entry, item));
      const [primary, ...duplicates] = matches;
      if (!primary) {
        next.push({ ...item, id: crypto.randomUUID(), is_checked: false });
        continue;
      }
      const amount = roundAmount(matches.reduce((total, entry) => total + entry.amount, item.amount));
      if (amount > 1_000_000) throw new Error(t("Combined shopping-list quantity cannot exceed 1,000,000"));
      next = next
        .filter((entry) => !duplicates.includes(entry))
        .map((entry) => entry === primary ? { ...entry, amount } : entry);
    }
    setPreviewItems(next);
  }

  const load = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabaseBrowser.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) {
      router.replace("/auth/login");
      return;
    }

    const [listResponse, recipes, inventory] = await Promise.all([
      fetch("/api/shopping-list", { cache: "no-store", credentials: "include" }),
      loadAllRows((from, to) =>
        supabaseBrowser
          .from("recipes")
          .select("*")
          .eq("user_id", session.user.id)
          .order("name", { ascending: true })
          .order("id")
          .range(from, to)
      ),
      loadAllRows((from, to) =>
        supabaseBrowser
          .from("inventory_items")
          .select("id, name, amount, unit, minimum_amount, category, subcategory, alpha_acid, ebc, hop_year")
          .eq("user_id", session.user.id)
          .order("id")
          .range(from, to)
      ),
    ]);
    if (listResponse.status === 403) {
      setPremiumRequired(true);
      return;
    }
    if (!listResponse.ok) {
      const result: { error?: string } = await listResponse.json();
      throw new Error(result.error || t("Could not load shopping list."));
    }
    const listResult: { items?: ShoppingItem[] } = await listResponse.json();
    setPremiumRequired(false);
    setAccountItems(listResult.items ?? []);
    setAccountRecipes(recipes as Recipe[]);
    setAccountInventory(
      inventory.map((item) => ({
        ...item,
        amount: Number(item.amount),
        minimum_amount: Number(item.minimum_amount ?? 0),
      }))
    );
  }, [router, t]);

  useEffect(() => {
    let active = true;
    load()
      .catch((loadError) => {
        console.error("Could not load shopping list", loadError);
        if (active) setError(t("Your shopping list could not be loaded. Please try again."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load, t]);

  useEffect(() => {
    try {
      setSubtractStock(localStorage.getItem(SUBTRACT_STORAGE_KEY) === "true");
    } catch {
      // Storage can be blocked; the choice then lasts until the page is closed.
    }
  }, []);

  function changeSubtractStock(subtract: boolean) {
    setSubtractStock(subtract);
    try {
      localStorage.setItem(SUBTRACT_STORAGE_KEY, String(subtract));
    } catch {
      // See above.
    }
  }

  async function addRecipeIngredients() {
    const recipe = recipes.find((item) => item.id === recipeId);
    if (!recipe) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const requirements = getSavedRecipeShoppingRequirements(recipe, inventory);
      const ingredients = requirements.map((item) => ({
        recipe_id: recipe.id,
        name: item.name,
        amount: item.amount ?? 0,
        unit: item.unit,
      }));
      if (!ingredients.length) {
        setMessage(t("This recipe has no ingredients to add."));
        return;
      }
      await addItems(ingredients);
      setMessage(`${t("Added")} ${ingredients.length} ${ingredients.length === 1 ? t("ingredient") : t("ingredients")} ${t("from")} ${recipe.name}.`);
    } catch (addError) {
      console.error("Could not add recipe ingredients to shopping list", addError);
      setError(addError instanceof Error ? addError.message : t("Could not add recipe ingredients."));
    } finally {
      setBusy(false);
    }
  }

  async function addManualItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const amount = newAmount.trim() ? Number(newAmount.replace(",", ".")) : 0;
      if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) {
        throw new Error(t("Enter a valid amount."));
      }
      const name = newName.trim();
      if (!name) throw new Error(t("Enter an item name up to 200 characters"));
      await addItems({
        name,
        amount,
        unit: newUnit.trim(),
        recipe_id: null,
      });
      setNewName("");
      setNewAmount("");
      setNewUnit("");
      setMessage(t("Item added."));
    } catch (addError) {
      console.error("Could not add shopping-list item", addError);
      setError(addError instanceof Error ? addError.message : t("Could not add item."));
    } finally {
      setBusy(false);
    }
  }

  async function toggleItem(item: ShoppingItem) {
    setError("");
    try {
      if (!premiumRequired) {
        await requestShoppingList("PATCH", { id: item.id, is_checked: !item.is_checked }, undefined, t);
      }
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, is_checked: !entry.is_checked } : entry
        )
      );
    } catch (updateError) {
      console.error("Could not update shopping-list item", updateError);
      setError(updateError instanceof Error ? updateError.message : t("Could not update item."));
    }
  }

  async function removeItem(item: ShoppingItem) {
    setError("");
    try {
      if (!premiumRequired) await requestShoppingList("DELETE", undefined, item.id, t);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch (deleteError) {
      console.error("Could not remove shopping-list item", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : t("Could not remove item."));
    }
  }

  async function clearShoppingList() {
    if (!items.length) return false;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!premiumRequired) await requestShoppingList("DELETE", undefined, undefined, t);
      setItems([]);
      setMessage(t("Shopping list cleared."));
      return true;
    } catch (clearError) {
      console.error("Could not clear shopping list", clearError);
      setError(clearError instanceof Error ? clearError.message : t("Could not clear shopping list."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const stock = subtractStock ? subtractInventory(items, inventory) : null;
  const isCovered = (item: ShoppingItem) => item.amount > 0 && stock?.get(item.id)?.toBuy === 0;
  const uncheckedItems = items.filter((item) => !item.is_checked && !isCovered(item));
  const coveredItems = items.filter((item) => !item.is_checked && isCovered(item));
  const checkedItems = items.filter((item) => item.is_checked);
  const Frame = premiumRequired ? PremiumPreview : Fragment;
  const SectionHeading = premiumRequired ? "h3" : "h2";

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-4xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20">
          <BackButton />
        </div>
        <div className="absolute right-4 top-3 z-20">
          <MenuOverlay current="shopping-list" />
        </div>
        <PageHeading
          title={t("Shopping list")}
          subtitle={t("Plan ingredients for your next brew.")}
        />
        {premiumRequired ? (
          <div className="rounded-xl border border-green-400/20 bg-green-500/10 p-6 text-center">
            <p className="text-white/80">{t("The shopping list is part of Batchlogg Premium.")}</p>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-white/65">
              {t("Build a list from saved recipes, account for ingredients already in your inventory, and keep track of what remains while you shop.")}
            </p>
            <Link href="/premium" className="mt-4 inline-block rounded-lg bg-green-700 px-5 py-3 font-semibold hover:bg-green-600">
              {t("Explore Premium")}
            </Link>
          </div>
        ) : (
          <PageGuide
            buttonLabel={t("Shopping list guide")}
            eyebrow={t("Get ready for your next brew")}
            title={t("Gather ingredients without losing track.")}
            description={t("Build a list from a saved recipe or add items yourself, then check them off as you shop.")}
            sectionHeading={t("Using your list")}
            sections={[
              {
                title: t("Add recipe ingredients"),
                description: t("Choose a recipe to add everything it needs. Repeated ingredients are combined."),
              },
              {
                title: t("Add items manually"),
                description: t("Enter an ingredient or supply, with an optional amount and unit, to keep other brewing needs on the list too."),
              },
              {
                title: t("Keep track while shopping"),
                description: t("Check items off as you find them. Remove individual entries, or clear the whole list when you want to start over."),
              },
            ]}
            illustration="shopping"
            footer={t("Select Subtract what I have in inventory to see only what you need to buy.")}
          />
        )}

        {loading ? (
          <PageLoading as="p" className="py-8 text-center text-white/60">{t("Loading your list…")}</PageLoading>
        ) : (
          <Frame>
            {premiumRequired && (
              <p className="mb-4 text-sm text-white/75">
                {t("Try a sample recipe, add items, and check them off. Changes here are not saved to your account.")}
              </p>
            )}
            {error && <p role="alert" className="mb-4 rounded-lg bg-red-950/50 p-3 text-center text-red-200">{error}</p>}
            {message && <p role="status" className="mb-4 rounded-lg bg-green-950/40 p-3 text-center text-green-200">{message}</p>}

            <section id="add-recipe-ingredients" className={`mb-8 rounded-xl border p-4 ${premiumRequired ? "border-green-400/25 bg-gradient-to-b from-green-500/10 to-white/5" : "border-white/10 bg-white/5"}`}>
              <SectionHeading className="mb-3 text-lg font-semibold text-green-300">{t("Add ingredients from a recipe")}</SectionHeading>
              <p className="mb-3 text-sm text-white/60">
                {t("Every ingredient in the recipe is added, and repeated ingredients are combined. Ingredients with no recorded amount are added without one.")}
              </p>
              {premiumRequired && (
                <div className="mb-4 rounded-lg border border-white/10 bg-black/20 p-3 text-sm text-white/75">
                  <p className="font-semibold">{t("Sample inventory")}</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {PREVIEW_INVENTORY.map((item) => (
                      <li key={item.id} className="rounded-md bg-white/10 px-2 py-1">
                        {item.name} <span className="whitespace-nowrap text-white/85">· {item.amount} {item.unit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-col gap-3 sm:flex-row">
                <label className="flex-1">
                  <span className="sr-only">{t("Choose recipe")}</span>
                  <select
                    value={recipeId}
                    onChange={(event) => setRecipeId(event.target.value)}
                    className="w-full rounded-lg border border-white/20 bg-black/40 p-3"
                  >
                    <option value="">{t("Choose a recipe")}</option>
                    {recipes.map((recipe) => (
                      <option key={recipe.id} value={recipe.id}>
                        {recipe.name} · {isKnownRecipeType(recipe.type) ? t(recipe.type) : recipe.type}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => void addRecipeIngredients()}
                  disabled={!recipeId || busy}
                  className="rounded-lg border border-green-500/50 bg-green-700/70 px-4 py-3 font-semibold hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? t("Adding…") : t("Add all ingredients")}
                </button>
              </div>
              {recipes.length === 0 && (
                <p className="mt-3 text-sm text-white/60">
                  {t("You don’t have any saved recipes yet.")} <Link href="/my-recipes" className="text-green-300 underline">{t("Create a recipe")}</Link>.
                </p>
              )}
            </section>

            <section className="mb-8 rounded-xl border border-white/10 bg-white/5 p-4">
              <SectionHeading className="mb-3 text-lg font-semibold text-green-300">{t("Add an item")}</SectionHeading>
              <form onSubmit={addManualItem} className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <label className="sr-only" htmlFor="shopping-item-name">{t("Item name")}</label>
                <input
                  id="shopping-item-name"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  maxLength={200}
                  required
                  placeholder={t("Ingredient or supply")}
                  className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
                />
                <label className="sr-only" htmlFor="shopping-item-amount">{t("Amount")}</label>
                <input
                  id="shopping-item-amount"
                  value={newAmount}
                  onChange={(event) => setNewAmount(event.target.value)}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={t("Amount")}
                  className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
                />
                <label className="sr-only" htmlFor="shopping-item-unit">{t("Unit")}</label>
                <input
                  id="shopping-item-unit"
                  value={newUnit}
                  onChange={(event) => setNewUnit(event.target.value)}
                  maxLength={32}
                  placeholder={t("Unit")}
                  className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg border border-white/20 bg-white/10 px-4 py-3 font-semibold hover:bg-white/20 disabled:opacity-50"
                >
                  {t("Add")}
                </button>
              </form>
            </section>

            {items.length === 0 ? (
              <section className="rounded-xl border border-white/10 bg-white/5 p-6 text-center">
                <SectionHeading className="font-semibold text-white">{premiumRequired ? t("The sample shopping list is empty.") : t("Your shopping list is empty.")}</SectionHeading>
                <p className="mt-2 text-sm text-white/60">
                  {t("Add ingredients from a recipe or create a list item manually.")}
                </p>
                <Link
                  href="#add-recipe-ingredients"
                  className="mt-4 inline-flex min-h-10 items-center rounded-lg border border-green-400/50 bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-600"
                >
                  {t("Add ingredients from a recipe")}
                </Link>
              </section>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-white/85">
                    <input type="checkbox" checked={subtractStock} onChange={(event) => changeSubtractStock(event.target.checked)}
                      className="h-5 w-5 shrink-0 accent-green-500" />
                    {t("Subtract what I have in inventory")}
                  </label>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    disabled={busy}
                    className="rounded-lg border border-red-400/30 bg-red-950/30 px-3 py-2 text-sm font-medium text-red-200 hover:bg-red-950/50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("Clear shopping list")}
                  </button>
                </div>
                <div className={`grid gap-6 ${premiumRequired && checkedItems.length > 0 ? "md:grid-cols-2" : ""}`}>
                  <ShoppingItems title={t("To buy")} items={uncheckedItems} stock={stock} heading={SectionHeading} onToggle={toggleItem} onRemove={removeItem} />
                  {coveredItems.length > 0 && (
                    <ShoppingItems title={t("Already in stock")} items={coveredItems} stock={stock} heading={SectionHeading} onToggle={toggleItem} onRemove={removeItem} />
                  )}
                  {checkedItems.length > 0 && (
                    <ShoppingItems title={t("In your basket")} items={checkedItems} stock={stock} heading={SectionHeading} onToggle={toggleItem} onRemove={removeItem} />
                  )}
                </div>
              </div>
            )}
            <ConfirmDialog
              open={confirmClearOpen}
              title={t("Clear shopping list?")}
              message={premiumRequired ? t("This clears the example list only.") : t("This will permanently remove every item from your shopping list. This action cannot be undone.")}
              confirmLabel={t("Clear list")}
              onConfirm={clearShoppingList}
              onCancel={() => setConfirmClearOpen(false)}
            />
          </Frame>
        )}
      </div>
    </main>
  );
}

function ShoppingItems({ title, items, stock, heading: Heading, onToggle, onRemove }: {
  title: string;
  items: ShoppingItem[];
  stock: Map<string, StockSplit> | null;
  heading: "h2" | "h3";
  onToggle: (item: ShoppingItem) => void;
  onRemove: (item: ShoppingItem) => void;
}) {
  const { t } = useTranslation();

  function amountText(item: ShoppingItem) {
    if (!(item.amount > 0)) return t("Amount not specified");
    const withUnit = (amount: number) => `${roundAmount(amount)} ${item.unit}`.trim();
    const split = stock?.get(item.id);
    if (!split?.inStock) return withUnit(item.amount);
    const inStock = t("{amount} in stock").replace("{amount}", withUnit(split.inStock));
    return split.toBuy > 0 ? `${withUnit(split.toBuy)} · ${inStock}` : inStock;
  }

  return (
    <section>
      <Heading className="mb-2 text-lg font-semibold text-green-300">{title}</Heading>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 p-3">
            <input
              type="checkbox"
              checked={item.is_checked}
              onChange={() => onToggle(item)}
              aria-label={`${item.is_checked ? t("Uncheck") : t("Check off")} ${item.name}`}
              className="h-5 w-5 accent-green-500"
            />
            <div className={`min-w-0 flex-1 ${item.is_checked ? "text-white/45 line-through" : ""}`}>
              <p className="break-words font-medium">{item.name}</p>
              <p className="text-sm text-white/55">
                {amountText(item)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRemove(item)}
              aria-label={`${t("Remove")} ${item.name}`}
              className="rounded border border-white/15 px-3 py-1.5 text-sm text-white/70 hover:bg-white/10"
            >
              {t("Remove")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}