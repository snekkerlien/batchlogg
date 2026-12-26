import type { SupabaseClient } from "@supabase/supabase-js";
import { withPlanReservations, type PlannedBrew, type StockItem } from "@/lib/brewing/plannedBrews";
import { ACTIVE_BATCH_STATUSES } from "@/lib/connect/batches";
import {
  findTakenStock,
  loadTakenStock,
  withReturnedStock,
  type BatchStart,
} from "@/lib/inventory/brewDayStock";
import { dryHopReservations, type DryHopStockBatch } from "@/lib/inventory/dryHopStock";

/** Planned brews of a user, first date first. */
export async function loadPlannedBrews(client: SupabaseClient, userId: string): Promise<PlannedBrew[]> {
  const [{ data, error }, taken] = await Promise.all([
    client
      .from("planned_brews")
      .select("id, recipe_id, planned_date, volume_l, kar_id, created_at, recipe:recipes(*)")
      .eq("user_id", userId)
      .order("planned_date")
      .order("created_at")
      .order("id"),
    loadTakenStock(client, userId),
  ]);
  // There are none before the migration is applied.
  if (error && ["42P01", "PGRST200", "PGRST205"].includes(error.code ?? "")) return [];
  if (error) throw error;
  const started = new Set(taken.map((row) => row.plan_id));
  return ((data ?? []) as unknown as PlannedBrew[]).map((plan) =>
    started.has(plan.id) ? { ...plan, stock_taken: true } : plan);
}

/** Adds the dry hops that active batches have reserved to the items of a user. */
export async function withBatchReservations<Item extends StockItem>(
  client: SupabaseClient,
  userId: string,
  items: Item[]
): Promise<(Item & Pick<StockItem, "reserved">)[]> {
  if (items.length === 0) return items;
  const { data, error } = await client
    .from("batches")
    .select("id, name, type, dry_hops, dry_hops_added, dry_hop_stock")
    .eq("user_id", userId)
    .in("status", ACTIVE_BATCH_STATUSES)
    .not("dry_hop_stock", "is", null);
  // Nothing can be reserved before the migration is applied.
  if (error?.code === "42703") return items;
  if (error) throw error;
  const reservations = dryHopReservations((data ?? []) as DryHopStockBatch[], items);
  return items.map((item) => {
    const reserved = reservations.get(item.id);
    return reserved ? { ...item, reserved } : item;
  });
}

/**
 * Adds everything that is reserved to the items of a user. Planned brews only reserve when the brewer
 * uses inventory for batches. With `starting`, it is what a batch can use: its planned brew and the ones
 * behind it are left out, and what its Brew Day already took counts as in stock, unless `keepTaken`.
 */
export async function withReservations<Item extends StockItem>(
  client: SupabaseClient,
  userId: string,
  items: Item[],
  starting?: BatchStart & { keepTaken?: boolean }
): Promise<(Item & Pick<StockItem, "reserved">)[]> {
  if (items.length === 0) return items;
  const taken = starting && !starting.keepTaken
    ? findTakenStock(await loadTakenStock(client, userId), starting)
    : null;
  const [batchItems, plans, { data: profile, error }] = await Promise.all([
    withBatchReservations(client, userId, withReturnedStock(items, taken)),
    loadPlannedBrews(client, userId),
    client.from("profiles").select("use_inventory_for_batches").eq("id", userId).maybeSingle(),
  ]);
  if (error) throw error;
  if (profile?.use_inventory_for_batches !== true) return batchItems;
  return withPlanReservations(batchItems, plans, starting?.planId || taken?.plan_id || undefined);
}
