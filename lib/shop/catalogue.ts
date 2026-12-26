export const HOMEBREW_NO = "https://www.homebrew.no";

/** How the shop packs malt. It is chosen for the whole order. */
export const MALT_PACKING = ["crushed", "crushedSeparate", "whole", "wholeSeparate"] as const;
export type MaltPacking = (typeof MALT_PACKING)[number];

export type ShopVariant = { id: string; title: string; price: number; available: boolean };
export type ShopProduct = { title: string; url: string; type: string; variants: ShopVariant[] };

const PAGE_SIZE = 250;
const MAX_PAGES = 20;
const TIMEOUT_MS = 10_000;
// Shopify shops have an open interface for showing their products elsewhere, which needs no key.
const QUERY = `query Products($after: String) {
  products(first: ${PAGE_SIZE}, after: $after, sortKey: ID) {
    pageInfo { hasNextPage endCursor }
    nodes {
      title handle productType
      variants(first: 10) { nodes { id title availableForSale price { amount } } }
    }
  }
}`;

// The shop doesn't say how many it has. A cart answers with how many of each it can deliver, and is
// forgotten by the shop when nobody opens it.
const STOCK_QUERY = `mutation Stock($lines: [CartLineInput!]!) {
  cartCreate(input: { lines: $lines }) {
    cart { lines(first: 250) { nodes { quantity merchandise { ... on ProductVariant { id price { amount } } } } } }
    userErrors { message }
  }
}`;
const CART_LINES = 250;

export type CartLine = { id: string; quantity: number };
export type Stock = { id: string; quantity: number; price: number };

type StockAnswer = {
  data?: {
    cartCreate?: {
      cart: { lines: { nodes: { quantity: number; merchandise: { id: string; price: { amount: string } } }[] } } | null;
      userErrors: { message: string }[];
    };
  };
};

const idOf = (globalId: string) => globalId.split("/").pop() ?? "";

function ask(query: string, variables: Record<string, unknown>, send: typeof fetch) {
  return send(`${HOMEBREW_NO}/api/2026-07/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

type Page = {
  data?: {
    products?: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: {
        title: string;
        handle: string;
        productType: string;
        variants: { nodes: { id: string; title: string; availableForSale: boolean; price: { amount: string } }[] };
      }[];
    };
  };
};

/** Every product in the shop. Throws when not all of them could be read. */
export async function readCatalogue(send: typeof fetch = fetch): Promise<ShopProduct[]> {
  const products: ShopProduct[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const response: Response = await ask(QUERY, { after }, send);
    if (!response.ok) throw new Error(`The shop answered ${response.status}`);
    const found = ((await response.json()) as Page).data?.products;
    if (!found) throw new Error("The shop did not send any products");
    for (const node of found.nodes) {
      products.push({
        title: node.title.replace(/\s+/g, " ").trim(),
        url: `${HOMEBREW_NO}/products/${node.handle}`,
        type: node.productType,
        variants: node.variants.nodes.map((variant) => ({
          id: idOf(variant.id),
          title: variant.title,
          price: Number(variant.price.amount),
          available: variant.availableForSale,
        })),
      });
    }
    if (!found.pageInfo.hasNextPage) return products;
    after = found.pageInfo.endCursor;
  }
  return products;
}

function combine(lines: CartLine[]) {
  const quantities = new Map<string, number>();
  for (const { id, quantity } of lines) quantities.set(id, (quantities.get(id) ?? 0) + quantity);
  return [...quantities].map(([id, quantity]) => ({ id, quantity }));
}

/** How many of each the shop can deliver now, up to the quantity. Throws when it can't be told. */
export async function checkStock(lines: CartLine[], send: typeof fetch = fetch): Promise<Stock[]> {
  const wanted = combine(lines);
  const stock: Stock[] = [];
  for (let start = 0; start < wanted.length; start += CART_LINES) {
    const part = wanted.slice(start, start + CART_LINES);
    const response = await ask(STOCK_QUERY, {
      lines: part.map(({ id, quantity }) => ({ merchandiseId: `gid://shopify/ProductVariant/${id}`, quantity })),
    }, send);
    if (!response.ok) throw new Error(`The shop answered ${response.status}`);
    const answer = ((await response.json()) as StockAnswer).data?.cartCreate;
    if (!answer?.cart) throw new Error(answer?.userErrors[0]?.message ?? "The shop did not answer about its stock");
    for (const { quantity, merchandise } of answer.cart.lines.nodes) {
      stock.push({ id: idOf(merchandise.id), quantity, price: Number(merchandise.price.amount) });
    }
  }
  return stock;
}

/** The name without when it is used, which recipes often add, such as "@ 5 min" or "(dry hop 3 days)". */
export function productName(name: string) {
  const cleaned = name
    .replace(/\s*@.*$/, " ")
    .replace(/\b(?:(?:for|at|i|ved|etter|siste|last)\s+)?\d+(?:[.,]\d+)?\s*[-–]?\s*(?:min(?:ute?s?|utt(?:er)?)?|h(?:ours?|rs?)?|timer?|days?|dag(?:er)?)(?![\p{L}\d])\.?/giu, " ")
    .replace(/(?<![\p{L}\d])(?:dry[\s-]?hop(?:s|ped|ping)?|tørrhuml(?:e|et|ing)|whirlpool|flame[\s-]?out|first wort)(?![\p{L}\d])/giu, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, "");
  return cleaned || name.trim();
}

/** Adds these to what is already in the shop's cart, and opens it. Every visit adds them again. */
export function cartUrl(lines: CartLine[]) {
  const query = new URLSearchParams();
  combine(lines).forEach(({ id, quantity }, index) => {
    query.set(`items[${index}][id]`, id);
    query.set(`items[${index}][quantity]`, String(quantity));
  });
  query.set("return_to", "/cart");
  return `${HOMEBREW_NO}/cart/add?${query}`;
}
