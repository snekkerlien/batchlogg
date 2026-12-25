import { normalizeOptionalUrl } from "@/lib/brewery/access";
import { fetchPublicFile } from "@/lib/brewery/public-fetch";

const MAX_RESPONSE_BYTES = 512 * 1024;

function findOffer(value: unknown): { amount: number; currency: string } | null {
  const pending: unknown[] = [value];
  while (pending.length) {
    const current = pending.pop();
    if (Array.isArray(current)) {
      pending.push(...current);
      continue;
    }
    if (typeof current !== "object" || current === null) continue;
    const record = current as Record<string, unknown>;
    const amount =
      typeof record.price === "number" || typeof record.price === "string"
        ? String(record.price).trim()
        : "";
    const currency =
      typeof record.priceCurrency === "string"
        ? record.priceCurrency.trim().toUpperCase()
        : "";
    if (/^\d{1,10}(?:\.\d{1,2})?$/.test(amount) && /^[A-Z]{3}$/.test(currency)) {
      const parsedAmount = Number(amount);
      if (Number.isFinite(parsedAmount) && parsedAmount < 10_000_000_000) {
        return { amount: parsedAmount, currency };
      }
    }
    for (const key of ["@graph", "offers", "priceSpecification"]) {
      if (record[key] !== undefined) pending.push(record[key]);
    }
  }
  return null;
}

function findMetadataPrice(html: string) {
  const metadata = new Map<string, string>();
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = new Map<string, string>();
    for (const attribute of tag[0].matchAll(
      /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g
    )) {
      attributes.set(
        attribute[1].toLowerCase(),
        attribute[2] ?? attribute[3] ?? attribute[4] ?? ""
      );
    }
    const key = (
      attributes.get("property") ??
      attributes.get("name") ??
      attributes.get("itemprop") ??
      ""
    ).toLowerCase();
    const content = attributes.get("content");
    if (key && content) metadata.set(key, content.trim());
  }
  const amount =
    metadata.get("product:price:amount") ??
    metadata.get("og:price:amount") ??
    metadata.get("price");
  const currency =
    metadata.get("product:price:currency") ??
    metadata.get("og:price:currency") ??
    metadata.get("pricecurrency");
  if (!amount || !currency || !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount)) return null;
  const parsedAmount = Number(amount);
  const normalizedCurrency = currency.toUpperCase();
  return Number.isFinite(parsedAmount) &&
    parsedAmount < 10_000_000_000 &&
    /^[A-Z]{3}$/.test(normalizedCurrency)
    ? { amount: parsedAmount, currency: normalizedCurrency }
    : null;
}

function findStructuredPrice(html: string) {
  for (const script of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    try {
      const result = findOffer(JSON.parse(script[1]));
      if (result) return result;
    } catch {
      // Ignore malformed JSON-LD and continue checking other product metadata.
    }
  }
  return null;
}

export async function detectProductPrice(value: unknown) {
  const normalizedUrl = normalizeOptionalUrl(value);
  if (!normalizedUrl) throw new Error("Enter a valid product page URL.");
  const page = await fetchPublicFile(normalizedUrl, {
    accept: "text/html,application/xhtml+xml",
    contentTypes: ["text/html", "application/xhtml+xml"],
    maxBytes: MAX_RESPONSE_BYTES,
  });
  const html = page.body.toString("utf8");
  const price = findStructuredPrice(html) ?? findMetadataPrice(html);
  if (!price) {
    throw new Error("No supported public price metadata was found on that page.");
  }
  return price;
}
