// No alcoholic drinks: Norwegian law bans advertising them, and the exceptions only cover
// a business's own website (alkoholloven § 9-2, alkoholforskriften chapter 14).
export const BREWERY_PRODUCT_CATEGORIES = [
  ["all-grain-kit", "All-grain kit"],
  ["fresh-wort-kit", "Fresh wort kit"],
  ["malt-extract-kit", "Malt extract kit"],
  ["non-alcoholic", "Non-alcoholic"],
  ["brewing-equipment", "Brewing equipment"],
  ["brewing-ingredients", "Brewing ingredients"],
  ["merchandise", "Merchandise"],
  ["other", "Other"],
] as const;

export function breweryProductCategoryLabel(category: string) {
  return BREWERY_PRODUCT_CATEGORIES.find(([value]) => value === category)?.[1];
}

const BEVERAGE_CATEGORIES = ["non-alcoholic"];
/** Drinks above this strength count as alcoholic (alkoholloven § 1-3). */
export const MAX_BEVERAGE_ABV = 2.5;
const BEER_KIT_CATEGORIES = ["all-grain-kit", "fresh-wort-kit", "malt-extract-kit"];

export function isBeverageProductCategory(category: string) {
  return BEVERAGE_CATEGORIES.includes(category);
}

export function isBeerKitProductCategory(category: string) {
  return BEER_KIT_CATEGORIES.includes(category);
}
