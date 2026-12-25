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

/** What is known about a hop or a malt. */
export type HopAndMaltDetails = { alpha_acid?: number | null; hop_year?: number | null; ebc?: number | null };

type ListedItem = HopAndMaltDetails & {
  recipe_id: string | null;
  recipe_ids?: string[];
  name: string;
  amount: number;
  unit: string;
  category?: string | null;
  subcategory?: string | null;
};

/** Every recipe that the items together are for. */
export function combineRecipeIds(items: Pick<ListedItem, "recipe_id" | "recipe_ids">[]) {
  return [...new Set(items.flatMap((item) => [...(item.recipe_id ? [item.recipe_id] : []), ...(item.recipe_ids ?? [])]))].slice(0, 100);
}

/** Whether two are clearly not the same, such as hops from different harvests. Something unknown can be either. */
export function detailsDiffer(a: HopAndMaltDetails, b: HopAndMaltDetails) {
  return (["alpha_acid", "hop_year", "ebc"] as const).some((field) =>
    a[field] != null && b[field] != null && Number(a[field]) !== Number(b[field]));
}

/** What a combined item keeps from the items it is made of. */
export function combineDetails(items: Omit<ListedItem, "name" | "amount" | "unit">[]) {
  const known = (field: keyof HopAndMaltDetails) => items.find((item) => item[field] != null)?.[field] ?? null;
  const placed = items.find((item) => item.category && item.subcategory) ?? items.find((item) => item.category);
  return {
    recipe_ids: combineRecipeIds(items),
    category: placed?.category ?? null,
    subcategory: placed?.subcategory ?? null,
    alpha_acid: known("alpha_acid"),
    hop_year: known("hop_year"),
    ebc: known("ebc"),
  };
}

/** Recipe needs and things the user asked to buy stay apart, since only the needs are covered by stock. */
export function canCombineShoppingItems(a: ListedItem, b: ListedItem) {
  return a.amount > 0 && b.amount > 0 &&
    (a.recipe_id === null) === (b.recipe_id === null) &&
    (!a.category || !b.category || a.category === b.category) &&
    !detailsDiffer(a, b) &&
    shoppingListItemKey(a.name, a.unit) === shoppingListItemKey(b.name, b.unit);
}

/**
 * Splits each recipe need into what is in stock and what is left to buy. Stock is used up from the top
 * of the list, so two recipes never count the same hops. Names found in several inventory categories
 * are left alone because the list does not know which one is meant. `reservedFor` is stock that is kept
 * for a planned brew, by recipe, so only items for that recipe can count on it.
 */
export function subtractInventory(
  items: (ListedItem & { id: string })[],
  inventory: { id: string; name: string; amount: number; unit: string; category: string; reservedFor?: Record<string, number> }[]
): Map<string, { inStock: number; toBuy: number }> {
  const remaining = new Map<string, number>();
  for (const item of inventory) {
    remaining.set(item.id, Math.max(0, item.amount));
    for (const [recipeId, amount] of Object.entries(item.reservedFor ?? {})) remaining.set(`${item.id}|${recipeId}`, amount);
  }
  return new Map(items.map((item) => {
    let toBuy = item.amount;
    if (item.recipe_id !== null && item.amount > 0) {
      const matches = inventory.filter((stock) =>
        normalizeIngredientName(stock.name) === normalizeIngredientName(item.name));
      if (new Set(matches.map((stock) => stock.category)).size === 1) {
        for (const stock of matches) {
          for (const source of [...combineRecipeIds([item]).map((recipeId) => `${stock.id}|${recipeId}`), stock.id]) {
            const available = convertIngredientAmount(remaining.get(source) ?? 0, stock.unit, item.unit);
            if (available === null) continue;
            const used = Math.min(toBuy, available);
            toBuy -= used;
            remaining.set(source, (remaining.get(source) ?? 0) - (convertIngredientAmount(used, item.unit, stock.unit) ?? 0));
          }
        }
      }
    }
    toBuy = roundAmount(toBuy);
    return [item.id, { toBuy, inStock: roundAmount(item.amount - toBuy) }];
  }));
}
