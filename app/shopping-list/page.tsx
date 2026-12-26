"use client";

import PageLoading from "@/app/components/PageLoading";
import { Fragment, type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { UnitInput, UnitSymbol, useUnits } from "@/app/components/Units";
import { formatQuantity } from "@/lib/units";
import { parseBatchVolume, scaleRecipe } from "@/lib/recipes/scaleRecipe";
import { isKnownRecipeType } from "@/lib/recipes/recipeTypes";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { availableStock } from "@/lib/inventory/dryHopStock";
import { withReservations } from "@/lib/inventory/loadReservations";
import { loadAllRows } from "@/lib/supabase/loadAllRows";
import {
  getSavedRecipeShoppingRequirements,
  type InventoryItem,
} from "@/lib/inventory/recipeInventory";
import { canCombineShoppingItems, combineDetails, combineRecipeIds, type HopAndMaltDetails, normalizeIngredientName, roundAmount, subtractInventory } from "@/lib/inventory/shoppingList";
import { findItemTypes, groupByType, shoppingListText, type ItemType } from "@/lib/inventory/shoppingGroups";
import { getInventorySubcategoryOptions, INVENTORY_CATEGORIES, SNUS_CATEGORIES } from "@/lib/inventory/categories";
import { findInventoryTarget, findNewItemDetails, findSameStock, type InventoryTarget } from "@/lib/inventory/boughtItem";
import BoughtItemDialog, { type BoughtItemQuestion } from "./BoughtItemDialog";
import ShopCartDialog from "./ShopCartDialog";

type Recipe = Record<string, unknown> & {
  id: string;
  name: string;
  type: string;
};

type ShoppingItem = HopAndMaltDetails & {
  id: string;
  recipe_id: string | null;
  /** Every recipe it is for. */
  recipe_ids?: string[];
  category?: string | null;
  subcategory?: string | null;
  name: string;
  amount: number;
  unit: string;
  is_checked: boolean;
  inventory_item_id?: string | null;
  inventory_amount?: number | null;
  inventory_unit?: string | null;
};

type StockSplit = { inStock: number; toBuy: number };

const SUBTRACT_STORAGE_KEY = "batchlogg.shopping-subtract-inventory";

const ADD_BOUGHT_STORAGE_KEY = "batchlogg.shopping-add-to-inventory";

type ShoppingItemInput = Pick<ShoppingItem, "recipe_id" | "name" | "amount" | "unit" | "category" | "subcategory" | keyof HopAndMaltDetails>;

const NO_DETAILS = { alpha_acid: "", hop_year: "", ebc: "" };

/** Alpha acid and harvest year, or color, the way the inventory shows them. */
function describeDetails(item: HopAndMaltDetails) {
  return [
    item.alpha_acid != null ? `${Number(item.alpha_acid)}%` : "",
    item.hop_year != null ? String(item.hop_year) : "",
    item.ebc != null ? `EBC ${Number(item.ebc)}` : "",
  ].filter(Boolean).join(" · ");
}

const PREVIEW_RECIPES: Recipe[] = [
  {
    id: "sample-pale-ale",
    name: "Sunset Pale Ale",
    type: "Beer",
    volume: 20,
    malts: [{ name: "Maris Otter", amount: 4, unit: "kg" }],
    hops: [{ name: "Citra", amount: 25 }, { name: "Citra", amount: 35 }],
  },
  {
    id: "sample-porter",
    name: "Midnight Porter",
    type: "Beer",
    volume: 20,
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
  method: "POST" | "PUT" | "PATCH" | "DELETE",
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
    item?: Partial<ShoppingItem>;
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
  const { system } = useUnits();
  const [accountItems, setAccountItems] = useState<ShoppingItem[]>([]);
  const [previewItems, setPreviewItems] = useState(PREVIEW_ITEMS);
  const [accountRecipes, setAccountRecipes] = useState<Recipe[]>([]);
  const [accountInventory, setAccountInventory] = useState<(InventoryItem & { reservedFor?: Record<string, number> })[]>([]);
  const [recipeId, setRecipeId] = useState("");
  // Null until the brewer changes it. Until then it is the volume in the recipe.
  const [recipeVolume, setRecipeVolume] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newUnit, setNewUnit] = useState("");
  // Empty until the brewer chooses. Until then it follows the name.
  const [chosenType, setChosenType] = useState<ItemType | null>(null);
  const [newDetails, setNewDetails] = useState(NO_DETAILS);
  const [loading, setLoading] = useState(true);
  const [premiumRequired, setPremiumRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [subtractStock, setSubtractStock] = useState(false);
  const [addBought, setAddBought] = useState(true);
  // Saved one at a time, so leaving the amount field and pressing something else both count.
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());
  const [boughtQuestion, setBoughtQuestion] = useState<{ item: ShoppingItem; question: BoughtItemQuestion } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const closeShop = useCallback(() => setShopOpen(false), []);
  const [removed, setRemoved] = useState<{ item: ShoppingItem; index: number } | null>(null);
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const items = premiumRequired ? previewItems : accountItems;
  const setItems = premiumRequired ? setPreviewItems : setAccountItems;
  const recipes = premiumRequired ? PREVIEW_RECIPES : accountRecipes;
  const inventory = premiumRequired ? PREVIEW_INVENTORY : accountInventory;
  const chosenRecipe = recipes.find((recipe) => recipe.id === recipeId);
  // A recipe without a volume can't be scaled.
  const savedVolume = parseBatchVolume(chosenRecipe?.volume);
  const chosenVolume = recipeVolume === null ? savedVolume : parseBatchVolume(recipeVolume);
  const isScaled = savedVolume !== null && chosenVolume !== null && chosenVolume !== savedVolume;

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
    // Stays open for the next one, also when this is the first item on the list.
    setAddOpen(true);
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
        next.push({ ...item, recipe_ids: combineRecipeIds([item]), id: crypto.randomUUID(), is_checked: false });
        continue;
      }
      const amount = roundAmount(matches.reduce((total, entry) => total + entry.amount, item.amount));
      if (amount > 1_000_000) throw new Error(t("Combined shopping-list quantity cannot exceed 1,000,000"));
      next = next
        .filter((entry) => !duplicates.includes(entry))
        .map((entry) => entry === primary ? { ...entry, amount, ...combineDetails([...matches, item]) } : entry);
    }
    setPreviewItems(next);
  }

  const loadInventory = useCallback(async (userId: string) => {
    const rows = await loadAllRows((from, to) =>
      supabaseBrowser
        .from("inventory_items")
        .select("id, name, amount, unit, minimum_amount, category, subcategory, alpha_acid, ebc, hop_year")
        .eq("user_id", userId)
        .order("id")
        .range(from, to)
    );
    const items = await withReservations(supabaseBrowser, userId, rows);
    setAccountInventory(
      items.map((item) => {
        const reservedFor: Record<string, number> = {};
        for (const plan of item.reserved?.plans ?? []) {
          reservedFor[plan.recipeId] = (reservedFor[plan.recipeId] ?? 0) + plan.amount;
        }
        return { ...item, amount: availableStock(item), minimum_amount: Number(item.minimum_amount ?? 0), reservedFor };
      })
    );
  }, []);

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

    const [listResponse, recipes] = await Promise.all([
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
      loadInventory(session.user.id),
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
  }, [loadInventory, router, t]);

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
      setAddBought(localStorage.getItem(ADD_BOUGHT_STORAGE_KEY) !== "false");
    } catch {
      // Storage can be blocked; the choice then lasts until the page is closed.
    }
  }, []);

  // Phones have a share menu worth using. Elsewhere the list is copied.
  useEffect(() => {
    setCanShare(typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches);
  }, []);

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), 10_000);
    return () => clearTimeout(timer);
  }, [removed]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_500);
    return () => clearTimeout(timer);
  }, [copied]);

  function changeSubtractStock(subtract: boolean) {
    setSubtractStock(subtract);
    try {
      localStorage.setItem(SUBTRACT_STORAGE_KEY, String(subtract));
    } catch {
      // See above.
    }
  }

  function changeAddBought(add: boolean) {
    setAddBought(add);
    try {
      localStorage.setItem(ADD_BOUGHT_STORAGE_KEY, String(add));
    } catch {
      // See above.
    }
  }

  async function addRecipeIngredients() {
    if (!chosenRecipe) return;
    const recipe = isScaled ? scaleRecipe(chosenRecipe, chosenVolume) : chosenRecipe;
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
      setMessage(`${t("Added")} ${ingredients.length} ${ingredients.length === 1 ? t("ingredient") : t("ingredients")} ${t("from")} ${recipe.name}${isScaled ? ` (${formatQuantity("volume", chosenVolume, system)})` : ""}.`);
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
        category: newType.category || null,
        subcategory: newType.subcategory || null,
        alpha_acid: newType.category === "hops" && newDetails.alpha_acid ? Number(newDetails.alpha_acid) : null,
        hop_year: newType.category === "hops" && newDetails.hop_year ? Number(newDetails.hop_year) : null,
        ebc: newType.category === "malts" && newDetails.ebc ? Number(newDetails.ebc) : null,
      });
      setNewName("");
      setNewAmount("");
      setNewUnit("");
      setChosenType(null);
      setNewDetails(NO_DETAILS);
      setMessage(t("Item added."));
    } catch (addError) {
      console.error("Could not add shopping-list item", addError);
      setError(addError instanceof Error ? addError.message : t("Could not add item."));
    } finally {
      setBusy(false);
    }
  }

  /** Saves changes to the list one after the other. */
  function inTurn(save: () => Promise<void>) {
    const saving = lastSave.current.then(save);
    lastSave.current = saving.catch(() => {});
    return saving;
  }

  /** Saves a check mark, together with what it adds to the inventory. Throws when it could not be saved. */
  function saveChecked(item: ShoppingItem, checked: boolean, inventoryTarget?: InventoryTarget) {
    return inTurn(async () => {
      let saved: Partial<ShoppingItem> = { is_checked: checked };
      if (!premiumRequired) {
        const result = await requestShoppingList("PATCH", { id: item.id, is_checked: checked, inventory: inventoryTarget }, undefined, t);
        saved = result.item ?? saved;
      }
      setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, ...saved } : entry)));
      if (inventoryTarget || item.inventory_item_id) {
        const { data: { session } } = await supabaseBrowser.auth.getSession();
        // The item is saved, so a failed refresh only means older amounts until the next visit.
        if (session) await loadInventory(session.user.id).catch((loadError) => console.error("Could not refresh inventory", loadError));
      }
    });
  }

  /** The shop may only have bigger bags than the list asks for. */
  async function changeBoughtAmount(item: ShoppingItem, amount: number) {
    if (!item.inventory_item_id) return;
    setError("");
    try {
      await saveChecked(item, true, { itemId: item.inventory_item_id, amount });
    } catch (updateError) {
      console.error("Could not change a bought amount", updateError);
      setError(updateError instanceof Error ? updateError.message : t("Could not update item."));
      throw updateError;
    }
  }

  function askAboutItem(item: ShoppingItem, amount: number) {
    const matches = findSameStock(item, stockItems);
    const changing = Boolean(item.inventory_item_id);
    setBoughtQuestion({
      item,
      question: {
        name: item.name,
        amount: changing ? String(item.inventory_amount ?? "") : amount > 0 ? String(roundAmount(amount)) : "",
        unit: item.unit,
        itemId: item.inventory_item_id ?? matches[0]?.id ?? "",
        details: findNewItemDetails(item, recipes),
        changing,
      },
    });
  }

  async function toggleItem(item: ShoppingItem) {
    setError("");
    setMessage("");
    const split = stock?.get(item.id);
    const amount = split ? split.toBuy : item.amount;
    // Nothing was bought when everything was in stock already.
    const adds = !item.is_checked && !premiumRequired && addBought && !(item.amount > 0 && amount === 0);
    const target = adds ? findInventoryTarget(item, amount, stockItems, recipes) : null;
    if (adds && !target) {
      askAboutItem(item, amount);
      return;
    }
    try {
      await saveChecked(item, !item.is_checked, target ?? undefined);
    } catch (updateError) {
      console.error("Could not update shopping-list item", updateError);
      setError(updateError instanceof Error ? updateError.message : t("Could not update item."));
    }
  }

  async function removeItem(item: ShoppingItem) {
    setError("");
    try {
      await inTurn(async () => {
        const index = items.findIndex((entry) => entry.id === item.id);
        const result = premiumRequired ? null : await requestShoppingList("DELETE", undefined, item.id, t);
        setItems((current) => current.filter((entry) => entry.id !== item.id));
        setRemoved({ item: { ...item, ...result?.item }, index });
      });
    } catch (deleteError) {
      console.error("Could not remove shopping-list item", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : t("Could not remove item."));
    }
  }

  async function undoRemove() {
    if (!removed) return;
    const { item, index } = removed;
    setRemoved(null);
    setError("");
    try {
      await inTurn(async () => {
        const result = premiumRequired ? null : await requestShoppingList("PUT", { item }, undefined, t);
        const restored = { ...item, ...result?.item };
        setItems((current) => [...current.slice(0, index), restored, ...current.slice(index)]);
      });
    } catch (undoError) {
      console.error("Could not bring back a shopping-list item", undoError);
      setError(undoError instanceof Error ? undoError.message : t("Could not add item."));
    }
  }

  async function shareList() {
    const text = shoppingListText(t("Shopping list"), groupByType(uncheckedItems, itemTypes).map((group) => ({
      label: t(group.label),
      items: group.items.map((item) => {
        const amount = stock?.get(item.id)?.toBuy ?? item.amount;
        const details = describeDetails(item);
        return { name: details ? `${item.name} (${details})` : item.name, amount: amount > 0 ? `${roundAmount(amount)} ${item.unit}`.trim() : undefined };
      }),
    })));
    setError("");
    try {
      if (canShare) {
        await navigator.share({ text });
      } else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
      }
    } catch (shareError) {
      // Closing the share menu is not an error.
      if (shareError instanceof DOMException && shareError.name === "AbortError") return;
      console.error("Could not share the shopping list", shareError);
      setError(t("The list could not be shared. Please try again."));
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
      setRemoved(null);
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

  const stockItems = inventory
    .filter((item) => !SNUS_CATEGORIES.some((category) => category === item.category))
    .sort((a, b) => a.name.localeCompare(b.name));
  const stock = subtractStock ? subtractInventory(items, inventory) : null;
  const isCovered = (item: ShoppingItem) => item.amount > 0 && stock?.get(item.id)?.toBuy === 0;
  const uncheckedItems = items.filter((item) => !item.is_checked && !isCovered(item));
  const coveredItems = items.filter((item) => !item.is_checked && isCovered(item));
  const checkedItems = items.filter((item) => item.is_checked);
  const itemTypes = useMemo(() => findItemTypes(inventory, recipes), [inventory, recipes]);
  const newType = chosenType ?? itemTypes.get(normalizeIngredientName(newName)) ?? { category: "", subcategory: "" };
  const newSubcategories = getInventorySubcategoryOptions(newType.category);
  const showAdd = premiumRequired || addOpen || items.length === 0;
  const toBuyCount = uncheckedItems.length + checkedItems.length;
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
                description: t("Choose a recipe to add everything it needs. Repeated ingredients are combined. Change the volume first if you want a smaller or larger batch."),
              },
              {
                title: t("Add items manually"),
                description: t("Enter an ingredient or supply, and choose its category. It is filled in for you when the name is in your inventory or recipes. Amount and unit are optional."),
              },
              {
                title: t("Buy at Homebrew.no"),
                description: t("Batchlogg finds products in the Norwegian shop that fit your list, and opens the cart there. You check the products first and pay in the shop."),
              },
              {
                title: t("Keep track while shopping"),
                description: t("Check items off as you buy them, and they are added to your inventory. If you bought more or less than the list says, change the amount on the item. Uncheck an item to take it out again. Clearing the list doesn't change your inventory."),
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

            {items.length > 0 && (
              <div className="mb-6 rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold tabular-nums">
                    {t("{done} of {total} done").replace("{done}", String(checkedItems.length)).replace("{total}", String(toBuyCount))}
                  </p>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    disabled={busy}
                    className="-my-1 rounded-lg px-3 py-2 text-sm font-medium text-red-200/90 hover:bg-red-950/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("Clear shopping list")}
                  </button>
                </div>
                <div aria-hidden="true" className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-green-500 transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${toBuyCount > 0 ? (checkedItems.length / toBuyCount) * 100 : 100}%` }} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {!premiumRequired && (
                    <button
                      type="button"
                      onClick={() => setAddOpen((open) => !open)}
                      aria-expanded={showAdd}
                      aria-controls={showAdd ? "add-items" : undefined}
                      className="min-h-11 rounded-lg border border-green-500/50 bg-green-800 px-4 text-sm font-semibold hover:bg-green-900"
                    >
                      <span aria-hidden="true" className="mr-1.5">{showAdd ? "−" : "+"}</span>{t("Add items")}
                    </button>
                  )}
                  {uncheckedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void shareList()}
                      className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 text-sm font-semibold hover:bg-white/20"
                    >
                      <span aria-live="polite">{copied ? t("Copied") : canShare ? t("Share list") : t("Copy list")}</span>
                    </button>
                  )}
                  {!premiumRequired && uncheckedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShopOpen(true)}
                      className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 text-sm font-semibold hover:bg-white/20"
                    >
                      {t("Buy at Homebrew.no")}
                    </button>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-8">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-white/85">
                    <input type="checkbox" checked={subtractStock} onChange={(event) => changeSubtractStock(event.target.checked)}
                      className="h-5 w-5 shrink-0 accent-green-500" />
                    {t("Subtract what I have in inventory")}
                  </label>
                  {!premiumRequired && (
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-white/85">
                      <input type="checkbox" checked={addBought} onChange={(event) => changeAddBought(event.target.checked)}
                        className="h-5 w-5 shrink-0 accent-green-500" />
                      {t("Add what I check off to my inventory")}
                    </label>
                  )}
                </div>
              </div>
            )}

            {showAdd && (
              <div id="add-items">
                <section className="mb-8 rounded-xl border border-white/10 bg-white/5 p-4">
                  <SectionHeading className="mb-3 text-lg font-semibold text-green-300">{t("Add an item")}</SectionHeading>
                  <form onSubmit={addManualItem} className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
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
                    <div className="flex flex-col gap-3 sm:col-span-3 sm:flex-row">
                      <select
                        aria-label={t("Category")}
                        value={newType.category}
                        onChange={(event) => setChosenType({ category: event.target.value, subcategory: "" })}
                        className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3 sm:flex-1"
                      >
                        <option value="">{t("Choose a category")}</option>
                        {INVENTORY_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{t(category.label)}</option>)}
                      </select>
                      {newSubcategories.length > 0 && (
                        <select
                          aria-label={t("Subcategory")}
                          value={newType.subcategory}
                          onChange={(event) => setChosenType({ ...newType, subcategory: event.target.value })}
                          className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3 sm:flex-1"
                        >
                          <option value="">{t("Choose a subcategory")}</option>
                          {newSubcategories.map((option) => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
                        </select>
                      )}
                      {newType.category === "hops" && (
                        <>
                          <input
                            aria-label={t("Alpha acid (%)")}
                            placeholder={t("Alpha acid (%)")}
                            type="number"
                            min="0.1" max="100" step="any"
                            value={newDetails.alpha_acid}
                            onChange={(event) => setNewDetails({ ...newDetails, alpha_acid: event.target.value })}
                            className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3 sm:w-0 sm:flex-1"
                          />
                          <input
                            aria-label={t("Harvest year")}
                            placeholder={t("Harvest year")}
                            type="number"
                            min="1900" max="2200" step="1"
                            value={newDetails.hop_year}
                            onChange={(event) => setNewDetails({ ...newDetails, hop_year: event.target.value })}
                            className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3 sm:w-0 sm:flex-1"
                          />
                        </>
                      )}
                      {newType.category === "malts" && (
                        <input
                          aria-label={t("Color (EBC)")}
                          placeholder={t("Color (EBC)")}
                          type="number"
                          min="0" max="10000" step="any"
                          value={newDetails.ebc}
                          onChange={(event) => setNewDetails({ ...newDetails, ebc: event.target.value })}
                          className="min-w-0 rounded-lg border border-white/20 bg-black/40 p-3 sm:w-0 sm:flex-1"
                        />
                      )}
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-lg border border-white/20 bg-white/10 px-6 py-3 font-semibold hover:bg-white/20 disabled:opacity-50"
                      >
                        {t("Add")}
                      </button>
                    </div>
                  </form>
                </section>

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
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <label className="min-w-0 flex-1">
                      <span className="mb-1.5 block text-sm font-semibold">{t("Choose recipe")}</span>
                      <select
                        value={recipeId}
                        onChange={(event) => {
                          setRecipeId(event.target.value);
                          setRecipeVolume(null);
                        }}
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
                    {savedVolume !== null && (
                      <label className="sm:w-32">
                        <span className="mb-1.5 block text-sm font-semibold">{t("Volume")} (<UnitSymbol kind="volume" />)</span>
                        <UnitInput
                          kind="volume"
                          min={0.1}
                          value={recipeVolume ?? String(savedVolume)}
                          onValueChange={setRecipeVolume}
                          className="w-full rounded-lg border border-white/20 bg-black/40 p-3"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => void addRecipeIngredients()}
                      disabled={!chosenRecipe || busy || (savedVolume !== null && chosenVolume === null)}
                      className="rounded-lg border border-green-500/50 bg-green-800 px-4 py-3 font-semibold hover:bg-green-900 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy ? t("Adding…") : t("Add all ingredients")}
                    </button>
                  </div>
                  {isScaled && (
                    <p className="mt-3 text-xs leading-5 text-white/60">
                      {t("The ingredients follow the volume. Additives and yeast keep the amounts in the recipe.")}
                    </p>
                  )}
                  {recipes.length === 0 && (
                    <p className="mt-3 text-sm text-white/60">
                      {t("You don’t have any saved recipes yet.")} <Link href="/my-recipes" className="text-green-300 underline">{t("Create a recipe")}</Link>.
                    </p>
                  )}
                </section>
              </div>
            )}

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
              <div className={`grid gap-6 ${premiumRequired && checkedItems.length > 0 ? "md:grid-cols-2" : ""}`}>
                {uncheckedItems.length > 0 && (
                  <ShoppingItems title={t("To buy")} items={uncheckedItems} types={itemTypes} recipes={recipes} stock={stock} heading={SectionHeading} onToggle={toggleItem} onRemove={removeItem} />
                )}
                {coveredItems.length > 0 && (
                  <ShoppingItems title={t("Already in stock")} items={coveredItems} recipes={recipes} stock={stock} heading={SectionHeading} onToggle={toggleItem} onRemove={removeItem} />
                )}
                {checkedItems.length > 0 && (
                  <ShoppingItems title={t("In your basket")} items={checkedItems} stock={stock} heading={SectionHeading} onToggle={toggleItem} onRemove={removeItem} onChange={(item) => askAboutItem(item, 0)} onAmount={changeBoughtAmount} />
                )}
              </div>
            )}
            {removed && createPortal(
              <div role="status" className="fixed inset-x-4 bottom-20 z-[95] mx-auto flex w-fit max-w-full items-center gap-3 rounded-xl border border-white/20 bg-zinc-900 py-2 pl-4 pr-2 text-sm text-white shadow-xl">
                <span className="min-w-0 break-words">{t("{item} removed").replace("{item}", () => removed.item.name)}</span>
                <button type="button" onClick={() => void undoRemove()}
                  className="min-h-10 shrink-0 rounded-lg px-3 font-semibold text-green-300 hover:bg-white/10">
                  {t("Undo")}
                </button>
              </div>,
              document.body
            )}
            {shopOpen && (
              <ShopCartDialog
                items={uncheckedItems.map((item) => ({
                  id: item.id,
                  name: item.name,
                  amount: roundAmount(stock?.get(item.id)?.toBuy ?? item.amount),
                  unit: item.unit,
                  category: item.category || itemTypes.get(normalizeIngredientName(item.name))?.category || null,
                  ebc: item.ebc ?? null,
                }))}
                onClose={closeShop}
              />
            )}
            {boughtQuestion && (
              <BoughtItemDialog
                question={boughtQuestion.question}
                inventory={stockItems}
                onSave={async (target) => {
                  await saveChecked(boughtQuestion.item, true, target);
                  setBoughtQuestion(null);
                }}
                onOnlyCheck={async () => {
                  await saveChecked(boughtQuestion.item, true);
                  setBoughtQuestion(null);
                }}
                onCancel={() => setBoughtQuestion(null)}
              />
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

function ShoppingItems({ title, items, types, recipes, stock, heading: Heading, onToggle, onRemove, onChange, onAmount }: {
  title: string;
  items: ShoppingItem[];
  /** Sorts the items under small headings. */
  types?: Map<string, ItemType>;
  /** Tells which recipes each item is for. */
  recipes?: Recipe[];
  stock: Map<string, StockSplit> | null;
  heading: "h2" | "h3";
  onToggle: (item: ShoppingItem) => void;
  onRemove: (item: ShoppingItem) => void;
  onChange?: (item: ShoppingItem) => void;
  onAmount?: (item: ShoppingItem, amount: number) => Promise<void>;
}) {
  const { t } = useTranslation();

  const groups = types ? groupByType(items, types) : [{ id: "all", label: "", items }];
  const listId = useId();

  function recipeNames(item: ShoppingItem) {
    const ids = combineRecipeIds([item]);
    return (recipes ?? []).filter((recipe) => ids.includes(recipe.id)).map((recipe) => recipe.name).join(", ");
  }

  /** The amount on the right of a line, and what is said about it under the name. */
  function describe(item: ShoppingItem): { amount?: string; note?: string } {
    const added = item.is_checked && Boolean(item.inventory_item_id);
    if (!(item.amount > 0)) return added ? {} : { note: t("Amount not specified") };
    const withUnit = (amount: number) => `${roundAmount(amount)} ${item.unit}`.trim();
    if (added) return { amount: t("Needed {amount}").replace("{amount}", () => withUnit(item.amount)) };
    const split = stock?.get(item.id);
    if (!split?.inStock) return { amount: withUnit(item.amount) };
    const inStock = t("{amount} in stock").replace("{amount}", () => withUnit(split.inStock));
    return split.toBuy > 0 ? { amount: withUnit(split.toBuy), note: inStock } : { amount: inStock };
  }

  return (
    <section className="self-start overflow-hidden rounded-xl border border-white/10 bg-white/5">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
        <Heading className="font-semibold text-green-300">{title}</Heading>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-sm tabular-nums text-white/75">{items.length}</span>
      </div>
      {groups.map((group) => (
        <Fragment key={group.id}>
          {groups.length > 1 && (
            <p id={`${listId}-${group.id}`} className="border-b border-white/10 bg-black/20 px-4 py-1.5 text-sm font-medium text-white/70 [ul+&]:border-t">{t(group.label)}</p>
          )}
          <ul aria-labelledby={groups.length > 1 ? `${listId}-${group.id}` : undefined} className="divide-y divide-white/10">
            {group.items.map((item) => {
              const { amount, note } = describe(item);
              const usedFor = recipeNames(item);
              const details = describeDetails(item);
              const added = item.is_checked && Boolean(item.inventory_item_id);
              return (
                <li key={item.id} className="py-1.5 pl-4 pr-2 transition-colors hover:bg-white/5">
                  <div className="flex items-center gap-2">
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <span className="relative h-6 w-6 shrink-0">
                        <input
                          type="checkbox"
                          checked={item.is_checked}
                          onChange={() => onToggle(item)}
                          aria-label={`${item.is_checked ? t("Uncheck") : t("Check off")} ${item.name}`}
                          className="peer h-6 w-6 cursor-pointer appearance-none rounded-full border-2 border-white/40 transition-colors checked:border-green-500 checked:bg-green-500 hover:border-green-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300"
                        />
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
                          className="pointer-events-none absolute inset-0 m-auto h-3.5 w-3.5 text-black opacity-0 peer-checked:opacity-100">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block break-words font-medium ${item.is_checked ? "text-white/60 line-through" : "text-white"}`}>{item.name}</span>
                        {details && <span className="block text-sm text-white/60">{details}</span>}
                        {note && <span className="block text-sm text-white/60">{note}</span>}
                        {usedFor && (
                          <span className="block break-words text-sm text-white/60">{t("For {recipes}").replace("{recipes}", () => usedFor)}</span>
                        )}
                      </span>
                      {amount && (
                        <span className={`shrink-0 text-right tabular-nums ${item.is_checked ? "text-sm text-white/60" : "font-semibold text-white"}`}>{amount}</span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() => onRemove(item)}
                      aria-label={`${t("Remove")} ${item.name}`}
                      title={t("Remove")}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  </div>
                  {added && (onAmount || onChange) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-1.5 pl-9 pr-2">
                      {onAmount && <BoughtAmount item={item} onSave={(value) => onAmount(item, value)} />}
                      <span className="text-sm text-green-300">✓ {t("In inventory")}</span>
                      {onChange && (
                        <button
                          type="button"
                          onClick={() => onChange(item)}
                          aria-label={t("Change what was added for {item}").replace("{item}", () => item.name)}
                          className="min-h-9 text-sm text-white/70 underline decoration-white/30 underline-offset-4 hover:text-white"
                        >
                          {t("Change")}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Fragment>
      ))}
    </section>
  );
}

/** What was added to the inventory. A changed amount is saved when the field is left. */
function BoughtAmount({ item, onSave }: { item: ShoppingItem; onSave: (amount: number) => Promise<void> }) {
  const { t } = useTranslation();
  const saved = String(roundAmount(Number(item.inventory_amount)));
  const [draft, setDraft] = useState(saved);

  useEffect(() => setDraft(saved), [saved]);

  function save() {
    const amount = Number(draft);
    if (!(amount > 0) || amount > 1_000_000) setDraft(saved);
    else if (draft !== saved) void onSave(amount).catch(() => setDraft(saved));
  }

  return (
    <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/75">
      <span>{t("Bought")}<span className="sr-only"> {item.name}</span></span>
      <span className="flex items-center rounded-lg border border-white/20 bg-black/40 pr-2.5 focus-within:border-green-400">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="w-20 bg-transparent py-1.5 pl-2.5 pr-1 text-right text-base tabular-nums text-white [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span>{item.inventory_unit}</span>
      </span>
    </label>
  );
}
