const PAGE_SIZE = 1000;

/**
 * Supabase returns at most 1,000 rows per request, so longer lists are read in parts.
 * The query needs a fixed order that ends with a unique column, or rows can be skipped or repeated.
 */
export async function loadAllRows<Row>(
  loadPart: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await loadPart(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) return rows;
  }
}

/** Splits a long list of IDs, which would otherwise make the address of the request too long. */
export function inParts<Item>(items: Item[], size = 100): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );
}
