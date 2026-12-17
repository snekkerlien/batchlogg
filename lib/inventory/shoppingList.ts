export function shoppingListItemKey(name: string, unit: string) {
  const normalizedName = name.trim().toLocaleLowerCase().replace(/\s+/g, " ");
  return `${normalizedName}\u0000${unit.trim().toLocaleLowerCase()}`;
}
