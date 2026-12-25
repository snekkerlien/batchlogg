export const BREWERY_PRODUCT_CATEGORIES = [
  ["all-grain-kit", "All-grain kit"],
  ["fresh-wort-kit", "Fresh wort kit"],
  ["malt-extract-kit", "Malt extract kit"],
  ["beer", "Beer"],
  ["cider", "Cider"],
  ["mead", "Mead"],
  ["wine", "Wine"],
  ["spirits", "Spirits"],
  ["non-alcoholic", "Non-alcoholic"],
  ["brewing-equipment", "Brewing equipment"],
  ["brewing-ingredients", "Brewing ingredients"],
  ["merchandise", "Merchandise"],
  ["other", "Other"],
] as const;

export function breweryProductCategoryLabel(category: string) {
  return BREWERY_PRODUCT_CATEGORIES.find(([value]) => value === category)?.[1];
}

const BEVERAGE_CATEGORIES = ["beer", "cider", "mead", "wine", "spirits", "non-alcoholic"];
const BEER_KIT_CATEGORIES = ["all-grain-kit", "fresh-wort-kit", "malt-extract-kit"];

export function isBeverageProductCategory(category: string) {
  return BEVERAGE_CATEGORIES.includes(category);
}

export function isBeerKitProductCategory(category: string) {
  return BEER_KIT_CATEGORIES.includes(category);
}
