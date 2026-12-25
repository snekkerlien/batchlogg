import { type ProductValues, readProductValues } from "@/lib/brewery/productValues";
import { parseCsvRecords } from "@/lib/recipes/recipeCsv";

/** A product from a shop, before the business has chosen what to add. */
export type ShopItem = {
  name: string;
  /** What the shop calls this type of product. */
  type: string;
  /** Our best guess, or empty when the business has to choose. */
  category: string;
  description: string;
  price: string;
  currency: string;
  url: string;
  imageUrl: string;
} & ProductValues;

export const MAX_SHOP_ITEMS = 3000;
const MAX_DESCRIPTION = 1500;
// Far longer than a real description. Reading the numbers in an endless one would take too long.
const MAX_SOURCE = 20_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", hellip: "…", deg: "°", aring: "å", oslash: "ø", aelig: "æ" };

export function plainText(html: string) {
  // In HTML a new line in the code is only a space.
  const source = /<(?:p|br|div|li|td|h[1-6]|span|table)\b/i.test(html) ? html.replace(/\s+/g, " ") : html;
  return source
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>|<\/(?:p|div|h[1-6]|ul|ol|tr)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (whole, decimal, hex, name) => {
      const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : null;
      if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// The first one that fits is used, so kits come before the ingredients and drinks in their names.
const CATEGORY_WORDS: [category: string, words: RegExp][] = [
  ["fresh-wort-kit", /fresh ?wort|ferskvørter|ferdig ?vørter/],
  // Many kits also say "ølsett", so the ones that say all-grain come first.
  ["all-grain-kit", /all[- ]?grain/],
  ["malt-extract-kit", /extract kit|beer kit|ekstrakt[- ]?(?:brygge)?(?:sett|pakke)|^ekstrakt$|ølsett/],
  ["all-grain-kit", /recipe kit|råvarepakke|bryggepakke|bryggesett/],
  ["brewing-ingredients", /\bmalts?\b|\bhops?\b|\bhumle|\byeasts?\b|gjær|\bhoney\b|honning|ingredien|ingrediens|safale|saflager|lallemand|pellets/],
  ["brewing-equipment", /equipment|utstyr|fermenter|gjæringskar|\bkeg|\bfat\b|kettle|kjele|pump|bottle|flaske|hydrometer|regulator|\btap\b|tappe|cleaner|vask|brewzilla|grainfather/],
  ["merchandise", /merch|t-?shirt|genser|hoodie|\bcaps?\b|\bglass|gavekort|gift card/],
  ["non-alcoholic", /non-?alcoholic|alcohol[- ]free|alkoholfri|\bsoda\b|\bbrus\b/],
  ["mead", /\bmead\b|mjød/],
  ["cider", /\bciders?\b|\bsider\b/],
  ["wine", /\bwines?\b|\bvin(?:er)?\b/],
  ["spirits", /\bspirits?\b|brennevin|whisky|whiskey|\bgin\b|akevitt|vodka|\brum\b/],
  ["beer", /\bbeers?\b|\bøl\b|\bipa\b|\blager\b|\bstout\b|\bpils|\bale\b|\bporter\b/],
];

const KIT_WORDS = CATEGORY_WORDS.slice(0, 4);
const MACHINES = /bryggemaskin|bryggeverk|brewing system|maltmølle|malt mill|maltkurv|falsk bunn|false bottom|whirlpool arm/;

const isKit = (text: string) => KIT_WORDS.some(([, words]) => words.test(text.toLocaleLowerCase()));

export function guessCategory(...texts: string[]) {
  if (MACHINES.test(texts[0]?.toLocaleLowerCase() ?? "")) return "brewing-equipment";
  // An "IPA kit" is a kit, also when only the type of product says so.
  const kit = KIT_WORDS.find(([, words]) => texts.some((text) => words.test(text.toLocaleLowerCase())));
  // There is no category for cider and seltzer kits, so the business has to choose.
  if (kit) return texts.slice(0, 2).some((text) => /cider|\bsider|seltzer/i.test(text)) ? "" : kit[0];
  for (const text of texts) {
    const found = CATEGORY_WORDS.find(([, words]) => words.test(text.toLocaleLowerCase()));
    if (found) return found[0];
  }
  return "";
}

const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const list = (value: unknown) => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

function httpsUrl(value: unknown) {
  try {
    const url = new URL(text(value).replace(/^\/\//, "https://"));
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && url.href.length <= 2048 ? url.href : "";
  } catch {
    return "";
  }
}

/** "1 299,50 kr" and "1,299.50" both become "1299.50". Empty when there is no price. */
export function priceText(value: unknown) {
  let digits = text(value).replace(/[^\d.,]/g, "").replace(/[.,]+$/, "");
  const decimals = /[.,](\d{1,2})$/.exec(digits)?.[1];
  digits = (decimals === undefined ? digits : digits.slice(0, -decimals.length - 1)).replace(/[.,]/g, "");
  if (!/^\d{1,10}$/.test(digits)) return "";
  return Number(`${digits}.${decimals ?? 0}`) > 0 ? `${digits}${decimals === undefined ? "" : `.${decimals}`}` : "";
}

function item(values: { name: unknown; type: unknown; hints?: string[]; description: unknown; fullText?: unknown; price: unknown; currency: unknown; url: unknown; imageUrl: unknown }): ShopItem | null {
  const name = plainText(text(values.name)).slice(0, 160).trim();
  if (!name) return null;
  // Some shops keep codes for their other systems here.
  const written = plainText(text(values.type)).slice(0, 120).trim();
  const type = /[=:;|]/.test(written) ? "" : written;
  const price = priceText(values.price);
  const currency = text(values.currency).toUpperCase();
  const readable = (html: unknown) => plainText(text(html).slice(0, MAX_SOURCE));
  const description = readable(values.description);
  return {
    name,
    type,
    category: guessCategory(name, type, ...(values.hints ?? [])),
    description: description.slice(0, MAX_DESCRIPTION),
    // Read before the text is shortened, since the numbers are often at the end.
    ...readProductValues(name, values.fullText === undefined ? description : readable(values.fullText)),
    price,
    currency: price && /^[A-Z]{3}$/.test(currency) ? currency : "",
    url: httpsUrl(values.url),
    imageUrl: httpsUrl(values.imageUrl),
  };
}

const filled = (items: (ShopItem | null)[]) => items.filter((entry): entry is ShopItem => entry !== null);

/** A server answer can't be larger than about 4 MB, so big shops get shorter descriptions instead of fewer products. */
export function fitAnswer(items: ShopItem[], room = 3_800_000) {
  const encoder = new TextEncoder();
  let limit = MAX_DESCRIPTION;
  let fitted = items;
  while (limit > 0 && encoder.encode(JSON.stringify(fitted)).length > room) {
    limit -= 250;
    fitted = items.map((entry) => ({ ...entry, description: entry.description.slice(0, limit) }));
  }
  return fitted;
}

/** One page from the open part of Shopify's Storefront API. */
export function readShopifyPage(answer: unknown, origin: string) {
  const products = record(record(record(answer).data).products);
  if (!Array.isArray(products.nodes)) return null;
  const pageInfo = record(products.pageInfo);
  return {
    items: filled(products.nodes.map((node) => {
      const product = record(node);
      const price = record(record(product.priceRange).minVariantPrice);
      return item({
        name: product.title,
        type: product.productType,
        // Accessories are often tagged with the kits they are used for.
        hints: [list(product.tags).map(text).filter((tag) => !text(product.productType) || !isKit(tag)).join(" ")],
        description: product.descriptionHtml ?? product.description,
        // Shopify writes 69.0 for 69.
        price: text(price.amount).replace(/\.0+$/, ""),
        currency: price.currencyCode,
        url: product.onlineStoreUrl || `${origin}/products/${encodeURIComponent(text(product.handle))}`,
        imageUrl: record(product.featuredImage).url,
      });
    })),
    next: pageInfo.hasNextPage === true && typeof pageInfo.endCursor === "string" ? pageInfo.endCursor : null,
  };
}

/** One page from WooCommerce's open Store API. */
export function readWooCommercePage(answer: unknown) {
  if (!Array.isArray(answer) || answer.some((product) => !("permalink" in record(product)))) return null;
  return filled(answer.map((entry) => {
    const product = record(entry);
    const prices = record(product.prices);
    const categories = list(product.categories).map((category) => text(record(category).name));
    // The price is in the smallest coin, such as 12900 for 129.00.
    const unit = Math.min(4, Math.max(0, Number(prices.currency_minor_unit) || 0));
    const amount = Number(text(prices.price) || Number.NaN) / 10 ** unit;
    return item({
      name: product.name,
      type: categories[0],
      hints: categories.slice(1),
      description: product.short_description || product.description,
      fullText: `${text(product.short_description)}<br>${text(product.description)}`,
      price: Number.isFinite(amount) ? String(Number(amount.toFixed(2))) : "",
      currency: prices.currency_code,
      url: product.permalink,
      imageUrl: record(list(product.images)[0]).src,
    });
  }));
}

const COLUMNS = {
  name: ["title", "name", "product name", "navn", "produktnavn", "varenavn", "tittel"],
  type: ["type", "product type", "product category", "categories", "category", "kategori", "produkttype", "varegruppe"],
  description: ["body (html)", "short description", "description", "beskrivelse", "product description"],
  price: ["variant price", "price", "regular price", "pris", "utsalgspris", "price (nok)"],
  currency: ["currency", "valuta", "price currency"],
  url: ["url", "product url", "link", "permalink", "lenke", "produktlenke"],
  image: ["image src", "images", "image", "image url", "bilde", "bilder", "product image url"],
};

/** A product file from Shopify, WooCommerce or any other shop with a header row. */
export function readCatalogueFile(content: string): ShopItem[] {
  const body = content.replace(/^\uFEFF/, "");
  const firstLine = body.split(/\r?\n/, 1)[0];
  const separator = [",", ";", "\t"].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const [header, ...rows] = parseCsvRecords(body, separator);
  const columns = (header ?? []).map((cell) => cell.trim().toLocaleLowerCase());
  const column = (names: string[]) => names.map((name) => columns.indexOf(name)).find((index) => index >= 0) ?? -1;
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([key, names]) => [key, column(names)])) as Record<keyof typeof COLUMNS, number>;
  if (at.name < 0) throw new Error("The file has no column with product names.");
  // WooCommerce uses "type" for simple and variable products.
  if (columns[at.type] === "type" && columns.includes("categories")) at.type = columns.indexOf("categories");
  const cell = (row: string[], key: keyof typeof COLUMNS) => (at[key] < 0 ? "" : row[at[key]] ?? "");
  return filled(rows.map((row) => item({
    // Shopify has a row for each size and picture, and only the first of them has the name.
    name: cell(row, "name"),
    type: cell(row, "type"),
    description: cell(row, "description"),
    price: cell(row, "price"),
    currency: cell(row, "currency"),
    url: cell(row, "url"),
    imageUrl: cell(row, "image").split(/,\s*(?=https?:)/)[0],
  }))).slice(0, MAX_SHOP_ITEMS);
}
