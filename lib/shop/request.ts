import { unstable_cache } from "next/cache";
import { productName, readCatalogue } from "./catalogue";
import type { WantedItem } from "./matchProducts";

// The same list is used for everyone. Price and stock are checked with the shop before anything is added to the cart.
export const loadCatalogue = unstable_cache(() => readCatalogue(), ["homebrew-no-catalogue-1"], { revalidate: 6 * 60 * 60 });

/** An item from a shopping list as the browser sent it, or null when it isn't one. */
export function readWantedItem(value: unknown): WantedItem | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, name, amount, unit, category, ebc } = value as Record<string, unknown>;
  if (typeof id !== "string" || id.length > 100 || typeof name !== "string" || !name.trim() || name.length > 200) return null;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) return null;
  return {
    id,
    name: productName(name),
    amount,
    unit: typeof unit === "string" ? unit.slice(0, 32) : "",
    category: typeof category === "string" && category ? category : null,
    ebc: typeof ebc === "number" && Number.isFinite(ebc) ? ebc : null,
  };
}
