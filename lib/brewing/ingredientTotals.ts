type Row = { name?: unknown; amount?: unknown };

function amountOf(row: Row) {
  const amount = Number(String(row.amount ?? "").replace(",", "."));
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function rowsOf(rows: unknown): Row[] {
  return Array.isArray(rows) ? rows.filter((row) => row && typeof row === "object" && amountOf(row) > 0) : [];
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export type IngredientTotals = {
  /** Kilos of malt, or null when there is nothing to add up. */
  malt: number | null;
  /** Grams of hops, dry hops included, or null when there is nothing to add up. */
  hops: number | null;
  /** Grams of each hop that is added more than once, but only when there are other hops too. */
  hopsByName: { name: string; amount: number }[];
};

export function ingredientTotals(recipe: { malts?: unknown; hops?: unknown; dry_hops?: unknown }): IngredientTotals {
  const malts = rowsOf(recipe.malts);
  const hops = [...rowsOf(recipe.hops), ...rowsOf(recipe.dry_hops)];
  const sum = (rows: Row[]) => (rows.length > 1 ? round(rows.reduce((total, row) => total + amountOf(row), 0)) : null);
  const byName = new Map<string, { name: string; amount: number; times: number }>();
  for (const hop of hops) {
    const name = String(hop.name ?? "").trim();
    if (!name) continue;
    const known = byName.get(name.toLocaleLowerCase()) ?? { name, amount: 0, times: 0 };
    byName.set(name.toLocaleLowerCase(), { name: known.name, amount: known.amount + amountOf(hop), times: known.times + 1 });
  }
  return {
    malt: sum(malts),
    hops: sum(hops),
    hopsByName: byName.size > 1
      ? [...byName.values()].filter((hop) => hop.times > 1).map(({ name, amount }) => ({ name, amount: round(amount) }))
      : [],
  };
}
