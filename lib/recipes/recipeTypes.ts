export const RECIPE_TYPES: readonly string[] = [
  "Mead", "Beer", "Cider", "Wine", "Seltzer", "Braggot", "Vegetables", "Other",
];

export function isKnownRecipeType(type: string): boolean {
  return RECIPE_TYPES.includes(type);
}
