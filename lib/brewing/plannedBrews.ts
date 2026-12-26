import { convertIngredientAmount } from "@/lib/inventory/convertIngredientAmount";
import { availableStock, type StockReservation } from "@/lib/inventory/dryHopStock";
import {
  findRequirementItems,
  recipeRequirementsFromSavedRecipe,
  type InventoryItem,
  type RecipeInventoryRequirement,
} from "@/lib/inventory/recipeInventory";
import { normalizeIngredientName, roundAmount } from "@/lib/inventory/shoppingList";
import { scaleRecipe } from "@/lib/recipes/scaleRecipe";
import { isYeastSelectionKey, readYeasts, yeastCount } from "@/lib/recipes/yeasts";

export const FREE_MAX_PLANNED_BREWS = 1;
export const MAX_PLANNED_VOLUME_L = 100_000;

export type PlannedBrew = {
  id: string;
  recipe_id: string;
  planned_date: string;
  volume_l: number;
  kar_id: string | null;
  created_at: string;
  recipe: (Record<string, unknown> & { id: string; name: string | null }) | null;
  /** Its Brew Day has started and took the ingredients. See lib/inventory/brewDayStock.ts. */
  stock_taken?: boolean;
};

export type PlanNeed = {
  name: string;
  amount: number;
  unit: string;
  missing: number;
};

export type PlanStock = {
  needs: PlanNeed[];
  /** Ingredients without an amount, or that fit several items or none of their units. */
  unclear: string[];
};

export type StockItem = Pick<InventoryItem, "id" | "name" | "unit" | "category" | "subcategory"> & {
  amount: number | string;
  reserved?: StockReservation;
};

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The first date is first in line for the stock. */
export function comparePlans(
  a: Pick<PlannedBrew, "id" | "planned_date" | "created_at">,
  b: Pick<PlannedBrew, "id" | "planned_date" | "created_at">
) {
  return a.planned_date.localeCompare(b.planned_date) ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id);
}

function planRequirements(plan: PlannedBrew): RecipeInventoryRequirement[] {
  if (!plan.recipe) return [];
  const yeasts = readYeasts(plan.recipe);
  // Only the dry hops of a beer are still in stock after its Brew Day has started.
  const waiting = (requirement: RecipeInventoryRequirement) =>
    !plan.stock_taken || (plan.recipe?.type === "Beer" && requirement.selectionKey.startsWith("dryhop:"));
  return (recipeRequirementsFromSavedRecipe(scaleRecipe(plan.recipe, Number(plan.volume_l))) ?? [])
    .filter(waiting)
    .map((requirement) => {
      if (isYeastSelectionKey(requirement.selectionKey)) {
        return { ...requirement, amount: yeastCount(yeasts, requirement.selectionKey) };
      }
      // Recipes keep honey in kilograms.
      if (requirement.selectionKey === "honey") return { ...requirement, unit: "kg" };
      return requirement;
    });
}

function amountInStockUnit(requirement: RecipeInventoryRequirement, amount: number, unit: string) {
  if (isYeastSelectionKey(requirement.selectionKey)) {
    // The recipe counts packages, so yeast that is weighed or measured can't be compared.
    const measured = convertIngredientAmount(1, "g", unit) ?? convertIngredientAmount(1, "ml", unit);
    return measured === null ? amount : null;
  }
  return requirement.unit ? convertIngredientAmount(amount, requirement.unit, unit) : amount;
}

/**
 * Shares the stock between planned brews, first date first. Stock that is reserved for batches is
 * already set aside. With `until`, only the brews ahead of that one get their share.
 */
export function allocatePlans(plans: PlannedBrew[], items: StockItem[], until?: string) {
  const tracked = items.filter((item) => !/\bwater\b/i.test(item.name)) as (StockItem & InventoryItem)[];
  const left = new Map(tracked.map((item) => [item.id, availableStock(item)]));
  const reserved = new Map<string, NonNullable<StockReservation["plans"]>>();
  const stock = new Map<string, PlanStock>();

  for (const plan of [...plans].sort(comparePlans)) {
    if (plan.id === until) break;
    const needs = new Map<string, PlanNeed & { itemId: string | null }>();
    const unclear = new Set<string>();
    for (const requirement of planRequirements(plan)) {
      const matches = findRequirementItems(requirement, tracked);
      if (requirement.amount === null || matches.length > 1) {
        unclear.add(requirement.name);
        continue;
      }
      const item = matches[0] ?? null;
      const unit = item?.unit ?? (isYeastSelectionKey(requirement.selectionKey) ? "pcs" : requirement.unit);
      const amount = amountInStockUnit(requirement, requirement.amount, unit);
      if (amount === null) {
        unclear.add(requirement.name);
        continue;
      }
      const key = item?.id ?? `${normalizeIngredientName(requirement.name)}|${unit}`;
      const need = needs.get(key);
      if (need) need.amount += amount;
      else needs.set(key, { name: item?.name ?? requirement.name, amount, unit, missing: 0, itemId: item?.id ?? null });
    }
    for (const need of needs.values()) {
      const available = need.itemId ? left.get(need.itemId) ?? 0 : 0;
      const taken = Math.min(need.amount, available);
      need.missing = need.amount - taken;
      if (need.itemId && taken > 0) {
        left.set(need.itemId, available - taken);
        reserved.set(need.itemId, [...(reserved.get(need.itemId) ?? []), {
          id: plan.id,
          recipeId: plan.recipe_id,
          name: plan.recipe?.name ?? null,
          date: plan.planned_date,
          amount: taken,
        }]);
      }
    }
    stock.set(plan.id, {
      needs: [...needs.values()].map(({ name, amount, unit, missing }) => ({
        name,
        amount: roundAmount(amount),
        unit,
        missing: roundAmount(missing),
      })),
      unclear: [...unclear],
    });
  }
  return { reserved, stock };
}

/** Adds what planned brews have reserved to items that already have the reservations of batches. */
export function withPlanReservations<Item extends StockItem>(items: Item[], plans: PlannedBrew[], until?: string): Item[] {
  if (plans.length === 0) return items;
  const { reserved } = allocatePlans(plans, items, until);
  return items.map((item) => {
    const itemPlans = reserved.get(item.id);
    if (!itemPlans) return item;
    const amount = itemPlans.reduce((total, plan) => total + plan.amount, item.reserved?.amount ?? 0);
    return { ...item, reserved: { amount, batches: item.reserved?.batches ?? [], plans: itemPlans } };
  });
}
