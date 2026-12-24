import { convertIngredientAmount } from "@/lib/inventory/convertIngredientAmount";

export function normalizeIngredientName(name: string) {
  return name.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

/** Hides floating point noise such as 8.399999999999999. */
export function roundAmount(amount: number) {
  return Math.round(amount * 1000) / 1000;
}

export function shoppingListItemKey(name: string, unit: string) {
  return `${normalizeIngredientName(name)}\u0000${unit.trim().toLocaleLowerCase()}`;
}

type ListedItem = { recipe_id: string | null; name: string; amount: number; unit: string };

/** Recipe needs and things the user asked to buy stay apart, since only the needs are covered by stock. */
export function canCombineShoppingItems(a: ListedItem, b: ListedItem) {
  return a.amount > 0 && b.amount > 0 &&
    (a.recipe_id === null) === (b.recipe_id === null) &&
    shoppingListItemKey(a.name, a.unit) === shoppingListItemKey(b.name, b.unit);
}

/**
 * Splits each recipe need into what is in stock and what is left to buy. Stock is used up from the top
 * of the list, so two recipes never count the same hops. Names found in several inventory categories
 * are left alone because the list does not know which one is meant.
 */
export function subtractInventory(
  items: (ListedItem & { id: string })[],
  inventory: { id: string; name: string; amount: number; unit: string; category: string }[]
): Map<string, { inStock: number; toBuy: number }> {
  const remaining = new Map(inventory.map((item) => [item.id, Math.max(0, item.amount)]));
  return new Map(items.map((item) => {
    let toBuy = item.amount;
    if (item.recipe_id !== null && item.amount > 0) {
      const matches = inventory.filter((stock) =>
        normalizeIngredientName(stock.name) === normalizeIngredientName(item.name));
      if (new Set(matches.map((stock) => stock.category)).size === 1) {
        for (const stock of matches) {
          const available = convertIngredientAmount(remaining.get(stock.id) ?? 0, stock.unit, item.unit);
          if (available === null) continue;
          const used = Math.min(toBuy, available);
          toBuy -= used;
          remaining.set(stock.id, (remaining.get(stock.id) ?? 0) - (convertIngredientAmount(used, item.unit, stock.unit) ?? 0));
        }
      }
    }
    toBuy = roundAmount(toBuy);
    return [item.id, { toBuy, inStock: roundAmount(item.amount - toBuy) }];
  }));
}
