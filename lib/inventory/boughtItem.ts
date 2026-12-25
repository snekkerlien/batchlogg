import { getInventoryItemCategory } from "@/lib/inventory/categories";
import { convertIngredientAmount } from "@/lib/inventory/convertIngredientAmount";
import { recipeRequirementsFromSavedRecipe } from "@/lib/inventory/recipeInventory";
import { detailsDiffer, type HopAndMaltDetails, normalizeIngredientName, roundAmount } from "@/lib/inventory/shoppingList";

export type NewItemDetails = {
  category: string;
  subcategory: string;
  alpha_acid: string;
  ebc: string;
  hop_year: string;
};

export type InventoryTarget =
  | { itemId: string; amount: number }
  | { newItem: NewItemDetails & { name: string; unit: string }; amount: number };

type StockItem = HopAndMaltDetails & { id: string; name: string; unit: string; category?: string | null; subcategory?: string | null };
type ListedItem = HopAndMaltDetails & { name: string; recipe_id: string | null; category?: string | null; subcategory?: string | null };
type Recipe = Record<string, unknown> & { id: string };

function positive(value: unknown) {
  const number = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(number) && number > 0;
}

/** What the brewer's recipes tell about an ingredient that is not in the inventory yet. */
export function findIngredientDetails(name: string, recipes: Recipe[], recipeId: string | null): NewItemDetails | null {
  const wanted = normalizeIngredientName(name);
  const sameName = (value: unknown) => typeof value === "string" && normalizeIngredientName(value) === wanted;
  for (const recipe of [...recipes].sort((a, b) => Number(b.id === recipeId) - Number(a.id === recipeId))) {
    const requirement = recipeRequirementsFromSavedRecipe(recipe, { includeUnmeasured: true })
      ?.find((entry) => sameName(entry.name));
    const place = requirement?.inventoryFilters?.[0] ?? requirement;
    if (!place?.category) continue;
    const rows = [recipe.malts, recipe.hops, recipe.dry_hops]
      .flatMap((list) => (Array.isArray(list) ? list : []))
      .filter((row) => sameName(row?.name));
    const text = (field: string) => String(rows.find((row) => positive(row[field]))?.[field] ?? "").replace(",", ".");
    return {
      category: place.category,
      subcategory: place.subcategory ?? "",
      alpha_acid: place.category === "hops" ? text("alpha") : "",
      ebc: place.category === "malts" ? text("ebc") : "",
      hop_year: place.category === "hops" ? text("year") : "",
    };
  }
  return null;
}

/** Stock with the same name that fits what was entered on the list. Another harvest is not the same hop. */
export function findSameStock<Stock extends StockItem>(item: ListedItem, inventory: Stock[]): Stock[] {
  return inventory.filter((stock) =>
    normalizeIngredientName(stock.name) === normalizeIngredientName(item.name) &&
    (!item.category || !stock.category || getInventoryItemCategory(stock.category, stock.subcategory).category === item.category) &&
    !detailsDiffer(item, stock));
}

/** The details for a new inventory item. What was entered on the list goes first. */
export function findNewItemDetails(item: ListedItem, recipes: Recipe[]): NewItemDetails | null {
  const found = findIngredientDetails(item.name, recipes, item.recipe_id);
  if (!item.category) return found;
  const known = found?.category === item.category ? found : null;
  return {
    category: item.category,
    subcategory: item.subcategory || known?.subcategory || "",
    alpha_acid: String(item.alpha_acid ?? known?.alpha_acid ?? ""),
    ebc: String(item.ebc ?? known?.ebc ?? ""),
    hop_year: String(item.hop_year ?? known?.hop_year ?? ""),
  };
}

/** Where a bought item goes, or null when the brewer has to tell. */
export function findInventoryTarget(
  item: ListedItem & { unit: string },
  amount: number,
  inventory: StockItem[],
  recipes: Recipe[]
): InventoryTarget | null {
  if (!(amount > 0) || !item.unit.trim()) return null;
  const matches = findSameStock(item, inventory);
  if (matches.length > 1) return null;
  if (matches.length === 1) {
    const converted = convertIngredientAmount(amount, item.unit, matches[0].unit);
    return converted ? { itemId: matches[0].id, amount: roundAmount(converted) || converted } : null;
  }
  const details = findNewItemDetails(item, recipes);
  if (
    !details ||
    details.subcategory === "Bottles" ||
    (details.category === "hops" && !details.alpha_acid) ||
    (details.category === "malts" && !details.ebc)
  ) return null;
  return { newItem: { ...details, name: item.name, unit: item.unit }, amount };
}
