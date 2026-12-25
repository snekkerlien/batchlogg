import { parseAddedDryHops, parseDryHops } from "@/lib/brewing/dryHopSchedule";
import { convertIngredientAmount } from "@/lib/inventory/convertIngredientAmount";

// Saved in batches.dry_hop_stock, by hop key (see lib/brewing/dryHopSchedule.ts). A dry hop is reserved
// in the brewer's inventory until it is checked off, and then `used` is what was taken from the item.
// The column is null for batches started without inventory.
export type DryHopStock = Record<string, { itemId: string; used?: number; unit?: string }>;

export type DryHopStockBatch = {
  id: string;
  name: string | null;
  type: string | null;
  dry_hops: unknown;
  dry_hops_added: unknown;
  dry_hop_stock: unknown;
};

export type StockReservation = {
  amount: number;
  batches: { id: string; name: string | null; amount: number }[];
  /** See lib/brewing/plannedBrews.ts. */
  plans?: { id: string; recipeId: string; name: string | null; date: string; amount: number }[];
};

type StockItem = { id: string; name: string; unit: string; category: string };

export function parseDryHopStock(value: unknown): DryHopStock | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const stock: DryHopStock = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!entry || typeof entry !== "object") continue;
    const { itemId, used, unit } = entry as Record<string, unknown>;
    if (typeof itemId !== "string") continue;
    stock[key] = {
      itemId,
      ...(typeof used === "number" ? { used } : {}),
      ...(typeof unit === "string" ? { unit } : {}),
    };
  }
  return stock;
}

/** What active batches still need from each item, in the unit of the item. */
export function dryHopReservations(
  batches: DryHopStockBatch[],
  items: { id: string; unit: string }[]
): Map<string, StockReservation> {
  const units = new Map(items.map((item) => [item.id, item.unit]));
  const reservations = new Map<string, StockReservation>();
  for (const batch of batches) {
    const stock = parseDryHopStock(batch.dry_hop_stock);
    if (!stock) continue;
    const added = parseAddedDryHops(batch.dry_hops_added);
    for (const hop of parseDryHops(batch.type, batch.dry_hops)) {
      const entry = Object.hasOwn(stock, hop.key) ? stock[hop.key] : null;
      const unit = entry && units.get(entry.itemId);
      if (!entry || !unit || hop.amount === null || Object.hasOwn(added, hop.key)) continue;
      const amount = convertIngredientAmount(hop.amount, "g", unit);
      if (amount === null) continue;
      const reservation = reservations.get(entry.itemId) ?? { amount: 0, batches: [] };
      reservation.amount += amount;
      const known = reservation.batches.find(({ id }) => id === batch.id);
      if (known) known.amount += amount;
      else reservation.batches.push({ id: batch.id, name: batch.name, amount });
      reservations.set(entry.itemId, reservation);
    }
  }
  return reservations;
}

/** What is left of an item when the reserved amount is kept aside. */
export function availableStock(item: { amount: number | string; reserved?: StockReservation }) {
  const available = Number(item.amount) - (item.reserved?.amount ?? 0);
  // Removes rounding errors such as 0.30000000000000004.
  return Math.max(0, Math.round(available * 1e6) / 1e6);
}

/**
 * Keeps what is known about each dry hop when the batch is edited, also when its contact time changed.
 * Hops that are new are linked to the item with the same name, when there is exactly one.
 */
export function updateDryHopStock(
  batch: { type: string | null; dry_hops: unknown; dry_hops_added: unknown; dry_hop_stock: unknown },
  newDryHops: unknown,
  items: StockItem[]
) {
  const oldHops = parseDryHops(batch.type, batch.dry_hops);
  const newHops = parseDryHops(batch.type, newDryHops);
  const oldAdded = parseAddedDryHops(batch.dry_hops_added);
  const oldStock = parseDryHopStock(batch.dry_hop_stock);
  const newKeys = new Set(newHops.map((hop) => hop.key));
  const changed = oldHops.filter((hop) => !newKeys.has(hop.key));
  const sameName = (left: string, right: string) => left.trim().toLowerCase() === right.trim().toLowerCase();

  const added: Record<string, string> = {};
  const stock: DryHopStock = {};
  for (const hop of newHops) {
    let previous = oldHops.find((old) => old.key === hop.key);
    if (!previous) {
      const index = changed.findIndex((old) => sameName(old.name, hop.name));
      if (index >= 0) [previous] = changed.splice(index, 1);
    }
    if (previous && Object.hasOwn(oldAdded, previous.key)) added[hop.key] = oldAdded[previous.key];
    if (previous && oldStock && Object.hasOwn(oldStock, previous.key)) {
      stock[hop.key] = oldStock[previous.key];
    } else if (oldStock && !Object.hasOwn(added, hop.key)) {
      const matches = items.filter((item) =>
        item.category === "hops" &&
        sameName(item.name, hop.name) &&
        convertIngredientAmount(1, "g", item.unit) !== null);
      if (matches.length === 1) stock[hop.key] = { itemId: matches[0].id };
    }
  }
  return { dry_hops_added: added, ...(oldStock ? { dry_hop_stock: stock } : {}) };
}
