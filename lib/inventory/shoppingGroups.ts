import {
  getInventoryItemCategory,
  INVENTORY_CATEGORIES,
  isInventorySubcategory,
  LEGACY_CATEGORY_ALIASES,
} from "@/lib/inventory/categories";
import { recipeRequirementsFromSavedRecipe } from "@/lib/inventory/recipeInventory";
import { normalizeIngredientName } from "@/lib/inventory/shoppingList";

type StockItem = { name: string; category: string; subcategory?: string | null };
export type ItemType = { category: string; subcategory: string };

/** The inventory category of each ingredient name, from the inventory first and then from the recipes. */
export function findItemTypes(inventory: StockItem[], recipes: Record<string, unknown>[]): Map<string, ItemType> {
  const types = new Map<string, ItemType>();
  const add = (name: string, category?: string | null, subcategory?: string | null) => {
    const key = normalizeIngredientName(name);
    if (!category || types.has(key)) return;
    const mapped = getInventoryItemCategory(category, subcategory);
    const id = LEGACY_CATEGORY_ALIASES[mapped.category] ?? mapped.category;
    if (!INVENTORY_CATEGORIES.some((entry) => entry.id === id)) return;
    types.set(key, { category: id, subcategory: isInventorySubcategory(id, mapped.subcategory) ? mapped.subcategory : "" });
  };
  for (const item of inventory) add(item.name, item.category, item.subcategory);
  for (const recipe of recipes) {
    for (const requirement of recipeRequirementsFromSavedRecipe(recipe, { includeUnmeasured: true }) ?? []) {
      const place = requirement.inventoryFilters?.[0] ?? requirement;
      add(requirement.name, place.category, place.subcategory);
    }
  }
  return types;
}

/** Sorts items under the chosen category, or else the one found by name. Whatever is not recognised comes last, as "Other". */
export function groupByType<Item extends { name: string; category?: string | null }>(items: Item[], types: Map<string, ItemType>) {
  const typeOf = (item: Item) => item.category || types.get(normalizeIngredientName(item.name))?.category || "other";
  return [...INVENTORY_CATEGORIES.map(({ id, label }) => ({ id: id as string, label: label as string })), { id: "other", label: "Other" }]
    .map((group) => ({ ...group, items: items.filter((item) => typeOf(item) === group.id) }))
    .filter((group) => group.items.length > 0);
}

/** The list as plain text, for a message to whoever does the shopping. */
export function shoppingListText(title: string, groups: { label: string; items: { name: string; amount?: string }[] }[]) {
  return [
    title,
    ...groups.map((group) => [
      ...(groups.length > 1 ? [group.label] : []),
      ...group.items.map((item) => `- ${item.name}${item.amount ? `: ${item.amount}` : ""}`),
    ].join("\n")),
  ].join("\n\n");
}
