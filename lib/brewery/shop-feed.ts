import { normalizeOptionalUrl } from "@/lib/brewery/access";
import { fetchPublicFile } from "@/lib/brewery/public-fetch";
import { fitAnswer, MAX_SHOP_ITEMS, readShopifyPage, readWooCommercePage, type ShopItem } from "@/lib/brewery/shopCatalogue";

const PAGE_BYTES = 12 * 1024 * 1024;
const TIME_LIMIT_MS = 30_000;
const PAGES_AT_ONCE = 4;
const SHOPIFY_VERSION = "2026-07";
// Shopify and WooCommerce both have an open part made for showing products on other sites, so the
// business never has to give us a password or key.
const SHOPIFY_QUERY = `query Products($after: String) {
  products(first: 100, after: $after, sortKey: TITLE) {
    pageInfo { hasNextPage endCursor }
    nodes {
      title handle productType tags onlineStoreUrl
      descriptionHtml
      featuredImage { url(transform: { maxWidth: 1200, preferredContentType: JPG }) }
      priceRange { minVariantPrice { amount currencyCode } }
    }
  }
}`;

async function readJson(url: string, json?: unknown): Promise<unknown> {
  const file = await fetchPublicFile(url, { accept: "application/json", contentTypes: ["application/json"], maxBytes: PAGE_BYTES, timeoutMs: 10_000, json });
  return JSON.parse(file.body.toString("utf8"));
}

async function readShopify(origin: string, until: number) {
  const items: ShopItem[] = [];
  let after: string | null = null;
  do {
    const page = readShopifyPage(await readJson(`${origin}/api/${SHOPIFY_VERSION}/graphql.json`, { query: SHOPIFY_QUERY, variables: { after } }), origin);
    if (!page) return items.length ? items : null;
    items.push(...page.items);
    after = page.next;
  } while (after && items.length < MAX_SHOP_ITEMS && Date.now() < until);
  return items;
}

async function readWooCommerce(origin: string, until: number) {
  const readPage = async (page: number) =>
    readWooCommercePage(await readJson(`${origin}/wp-json/wc/store/v1/products?per_page=100&page=${page}`));
  const items = await readPage(1);
  let isLast = !items || items.length < 100;
  for (let page = 2; items && !isLast && items.length < MAX_SHOP_ITEMS && Date.now() < until; page += PAGES_AT_ONCE) {
    const pages = await Promise.all(Array.from({ length: PAGES_AT_ONCE }, (_, index) => readPage(page + index)));
    for (const found of pages) {
      items.push(...(found ?? []));
      isLast ||= !found || found.length < 100;
    }
  }
  return items;
}

/** Every product in a shop, from its address. */
export async function readShop(address: unknown): Promise<{ shop: "Shopify" | "WooCommerce"; items: ShopItem[] }> {
  const url = typeof address === "string" && address.trim() ? normalizeOptionalUrl(address) : null;
  if (!url || !new URL(url).hostname.includes(".")) throw new Error("Write the address of your shop, such as shop.example.com.");
  const { origin } = new URL(url);
  const until = Date.now() + TIME_LIMIT_MS;
  const results = await Promise.allSettled([readShopify(origin, until), readWooCommerce(origin, until)]);
  for (const [index, shop] of (["Shopify", "WooCommerce"] as const).entries()) {
    const result = results[index];
    if (result.status === "fulfilled" && result.value?.length) return { shop, items: fitAnswer(result.value.slice(0, MAX_SHOP_ITEMS)) };
  }
  const failures = results.map((result) => (result.status === "rejected" ? String(result.reason?.message ?? result.reason) : ""));
  console.error("Could not read a shop catalogue", failures);
  // A page that doesn't exist only means that the shop uses another system.
  if (failures.every((failure) => /timed out|ENOTFOUND|ECONN|EAI_AGAIN/i.test(failure))) {
    throw new Error("The shop did not answer. Try again in a little while, or upload a product file.");
  }
  throw new Error("We could not find any products at that address. Upload a product file instead.");
}
