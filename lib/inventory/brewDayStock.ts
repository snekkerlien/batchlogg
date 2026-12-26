import type { SupabaseClient } from "@supabase/supabase-js";

// A shared Brew Day takes its ingredients when it starts. Registering its batch puts them back and takes what
// the batch really uses, in one step. See supabase/migrations/20261226140000_brew_day_stock.sql.
export type StockAmount = { name: string; amount: number; unit: string };

export type TakenStock = {
  event_id: string;
  plan_id: string | null;
  recipe_id: string | null;
  starts_at: string;
  usage: (StockAmount & { inventory_item_id: string })[];
};

/** What is being started. Used to find the Brew Day that already took the ingredients. */
export type BatchStart = { planId?: string | null; brewDayId?: string | null; recipeId?: string | null };

const SAME_BREW_DAYS = 3;

/** True before the migration is applied. */
export function isMissingBrewDayStock(error: { code?: string } | null | undefined) {
  return ["42P01", "PGRST205", "PGRST202", "42883"].includes(error?.code ?? "");
}

/** Brew Days that took ingredients and have no batch yet. */
export async function loadTakenStock(client: SupabaseClient, userId: string): Promise<TakenStock[]> {
  const { data, error } = await client
    .from("brew_day_stock")
    .select("event_id, plan_id, recipe_id, starts_at, usage")
    .eq("user_id", userId)
    .eq("status", "taken")
    .order("starts_at", { ascending: false });
  if (isMissingBrewDayStock(error)) return [];
  if (error) throw error;
  return (data ?? []) as TakenStock[];
}

/**
 * The Brew Day that a new batch belongs to: the one it is started from, the one with the same planned
 * brew, or a recent one with the same recipe, for hosts who register the batch in the vessel instead.
 */
export function findTakenStock(rows: TakenStock[], start: BatchStart, now = Date.now()): TakenStock | null {
  if (start.brewDayId) return rows.find((row) => row.event_id === start.brewDayId) ?? null;
  const planned = start.planId ? rows.find((row) => row.plan_id === start.planId) : undefined;
  if (planned) return planned;
  if (!start.recipeId) return null;
  return rows.find((row) =>
    row.recipe_id === start.recipeId &&
    (!start.planId || !row.plan_id) &&
    now - Date.parse(row.starts_at) <= SAME_BREW_DAYS * 86_400_000) ?? null;
}

/** The items as they are once the Brew Day has put its ingredients back. */
export function withReturnedStock<Item extends { id: string; amount: number | string; unit: string }>(
  items: Item[],
  taken: Pick<TakenStock, "usage"> | null
): Item[] {
  if (!taken) return items;
  return items.map((item) => {
    const amount = taken.usage
      .filter((entry) => entry.inventory_item_id === item.id && entry.unit === item.unit)
      .reduce((total, entry) => total + Number(entry.amount), 0);
    return amount > 0 ? { ...item, amount: Math.max(Number(item.amount), 0) + amount } : item;
  });
}
