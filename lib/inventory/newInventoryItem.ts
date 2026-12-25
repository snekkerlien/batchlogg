import { INVENTORY_BOTTLE_TYPES, INVENTORY_CATEGORIES, isInventorySubcategory, SNUS_CATEGORIES } from "@/lib/inventory/categories";

export type NewInventoryItem = {
  name: string;
  category: string;
  subcategory: string | null;
  amount: number;
  unit: string;
  minimum_amount: number;
  alpha_acid: number | null;
  ebc: number | null;
  hop_year: number | null;
  bottle_type: string | null;
};

/** Checks what was entered for a new inventory item, and throws a message for the user when it is wrong. */
export function parseNewInventoryItem(get: (field: string) => unknown): NewInventoryItem {
  const text = (field: string) => get(field)?.toString().trim() ?? "";
  const name = text("name");
  const category = text("category");
  const subcategory = text("subcategory");
  const bottleType = text("bottle_type");
  const unit = text("unit");
  const amount = Number(get("amount"));
  const minimum = Number(get("minimum_amount"));
  const alphaRaw = text("alpha_acid").replace(",", ".");
  const ebcRaw = text("ebc").replace(",", ".");
  const yearRaw = text("hop_year");
  const isHop = category === "hops";
  const isMalt = category === "malts";
  const isBottle = category === "packaging" && subcategory === "Bottles";
  const hopYear = isHop && yearRaw ? Number(yearRaw) : null;
  const alphaAcid = isHop ? Number(alphaRaw) : null;
  const ebc = isMalt ? Number(ebcRaw) : null;
  const selectedCategory = INVENTORY_CATEGORIES.find((item) => item.id === category);
  if (
    !category ||
    (!selectedCategory && !SNUS_CATEGORIES.some((value) => value === category)) ||
    !name ||
    !unit ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    !Number.isFinite(minimum) ||
    minimum < 0 ||
    (selectedCategory && subcategory && !isInventorySubcategory(selectedCategory.id, subcategory)) ||
    (isBottle && !INVENTORY_BOTTLE_TYPES.some((type) => type === bottleType)) ||
    (!isBottle && bottleType !== "")
  ) {
    throw new Error("Invalid inventory item");
  }
  if (isHop && (!alphaRaw || !Number.isFinite(alphaAcid) || alphaAcid! <= 0 || alphaAcid! > 100)) {
    throw new Error("Enter the alpha acid percentage (0-100) for hops.");
  }
  if (hopYear !== null && (!Number.isInteger(hopYear) || hopYear < 1900 || hopYear > 2200)) {
    throw new Error("Enter a valid harvest year for hops.");
  }
  if (isMalt && (!ebcRaw || !Number.isFinite(ebc) || ebc! < 0)) {
    throw new Error("Enter the EBC color value for malts.");
  }
  return {
    name,
    category,
    subcategory: subcategory || null,
    amount,
    unit,
    minimum_amount: minimum,
    alpha_acid: alphaAcid,
    ebc,
    hop_year: hopYear,
    bottle_type: isBottle ? bottleType : null,
  };
}
