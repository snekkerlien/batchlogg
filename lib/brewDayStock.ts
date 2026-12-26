import type { SupabaseClient } from "@supabase/supabase-js";
import { loadBrewDayRecipe } from "@/lib/brewDayRecipe";
import { isBrewDayLive } from "@/lib/brewDays";
import { allocatePlans, type PlannedBrew, type StockItem } from "@/lib/brewing/plannedBrews";
import { isMissingBrewDayStock, type StockAmount } from "@/lib/inventory/brewDayStock";
import { withReservations } from "@/lib/inventory/loadReservations";
import { loadAllRows } from "@/lib/supabase/loadAllRows";

export type BrewDayStock = {
  status: "taken" | "settled";
  planId: string | null;
  taken: StockAmount[];
  missing: StockAmount[];
  unclear: string[];
};

type StockEvent = {
  id: string;
  host_id: string;
  starts_at: string;
  ends_at: string | null;
  batch_id: string | null;
  recipe_id: string | null;
  recipe_snapshot: unknown;
};

/** What a Brew Day needs, and how much of it the host has. */
export function brewDayStockNeeds(
  event: Pick<StockEvent, "id" | "recipe_id" | "starts_at">,
  recipe: Record<string, unknown>,
  items: StockItem[]
) {
  const brew: PlannedBrew = {
    id: event.id,
    recipe_id: event.recipe_id ?? "",
    planned_date: event.starts_at.slice(0, 10),
    volume_l: Number(recipe.volume),
    kar_id: null,
    created_at: event.starts_at,
    // Dry hops in beer stay in stock until they are checked off on the batch.
    recipe: { ...recipe, ...(recipe.type === "Beer" ? { dry_hops: [] } : {}), id: event.recipe_id ?? "", name: null },
  };
  const { reserved, stock } = allocatePlans([brew], items);
  const usage = items.flatMap((item) => {
    const amount = (reserved.get(item.id) ?? []).reduce((total, share) => total + share.amount, 0);
    const rounded = Math.round(amount * 1e6) / 1e6;
    return rounded > 0 ? [{ inventory_item_id: item.id, name: item.name, amount: rounded, unit: item.unit }] : [];
  });
  const needs = stock.get(event.id);
  return {
    usage,
    missing: (needs?.needs ?? [])
      .filter((need) => need.missing > 0)
      .map(({ name, missing, unit }) => ({ name, amount: missing, unit })),
    unclear: needs?.unclear ?? [],
  };
}

export async function loadBrewDayStock(serviceRole: SupabaseClient, eventId: string): Promise<BrewDayStock | null> {
  const { data, error } = await serviceRole
    .from("brew_day_stock")
    .select("status, plan_id, usage, missing, unclear")
    .eq("event_id", eventId)
    .maybeSingle();
  if (isMissingBrewDayStock(error)) return null;
  if (error) throw new Error(`Could not load the Brew Day stock: ${error.message}`);
  if (!data) return null;
  const amounts = (rows: StockAmount[]) => rows.map(({ name, amount, unit }) => ({ name, amount: Number(amount), unit }));
  return {
    status: data.status,
    planId: data.plan_id,
    taken: amounts(data.usage),
    missing: amounts(data.missing),
    unclear: data.unclear,
  };
}

/**
 * Takes the ingredients of a Brew Day in progress from the host's inventory, when the host uses inventory
 * for batches. The database does it only once, so this can be called every time the host opens the room.
 */
export async function takeBrewDayStock(
  serviceRole: SupabaseClient,
  event: StockEvent,
  findPlan: () => Promise<{ id: string } | null>
) {
  if (event.batch_id || !isBrewDayLive(event.starts_at, event.ends_at)) return;
  const { data: handled, error: handledError } = await serviceRole
    .from("brew_day_stock")
    .select("event_id")
    .eq("event_id", event.id)
    .maybeSingle();
  if (handled || isMissingBrewDayStock(handledError)) return;
  if (handledError) throw new Error(`Could not check the Brew Day stock: ${handledError.message}`);

  const { data: profile, error: profileError } = await serviceRole
    .from("profiles")
    .select("use_inventory_for_batches")
    .eq("id", event.host_id)
    .maybeSingle();
  if (profileError) throw new Error(`Could not load the inventory setting: ${profileError.message}`);
  if (profile?.use_inventory_for_batches !== true) return;

  const [recipe, plan, rows] = await Promise.all([
    loadBrewDayRecipe(serviceRole, event),
    findPlan(),
    loadAllRows<StockItem>((from, to) =>
      serviceRole
        .from("inventory_items")
        .select("id, name, amount, unit, category, subcategory")
        .eq("user_id", event.host_id)
        .order("id")
        .range(from, to)
    ),
  ]);
  const items = await withReservations(serviceRole, event.host_id, rows, plan ? { planId: plan.id, keepTaken: true } : undefined);
  const { usage, missing, unclear } = brewDayStockNeeds(event, recipe, items);
  const { error } = await serviceRole.rpc("take_brew_day_stock", {
    p_event_id: event.id,
    p_plan_id: plan?.id ?? null,
    p_usage: usage,
    p_missing: missing,
    p_unclear: unclear,
  });
  if (error) throw new Error(`Could not take the Brew Day ingredients from the inventory: ${error.message}`);
}

/**
 * Closes the stock of a Brew Day, so it never takes anything (again). `putBack` returns what it took.
 * Returns whether it worked.
 */
export async function settleBrewDayStock(client: SupabaseClient, eventId: string, putBack: boolean) {
  const { error } = await client.rpc("settle_brew_day_stock", { p_event_id: eventId, p_return: putBack });
  if (!error || isMissingBrewDayStock(error)) return true;
  console.error("Could not close the Brew Day stock", error);
  return false;
}
