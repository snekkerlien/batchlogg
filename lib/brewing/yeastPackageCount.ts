/** The largest whole number the database can hold. */
export const MAX_YEAST_PACKAGES = 2_147_483_647;

export function parseYeastPackageCount(value: unknown): number | null {
  if (value === null || value === undefined) return null;

  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error("Enter a whole number of yeast packages greater than 0.");
  }

  const normalized = typeof value === "string" ? value.trim() : value;
  if (normalized === "") return null;

  const count = Number(normalized);
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_YEAST_PACKAGES
  ) {
    throw new Error("Enter a whole number of yeast packages greater than 0.");
  }

  return count;
}
