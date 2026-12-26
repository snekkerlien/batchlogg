// Takes private things out of what a bug report picks up by itself.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PRIVATE_KEY = /token|code|secret|password|hash|key|email|^(q|query|search|name)$/i;
// These addresses hold a key that opens the page for anyone.
const KEY_IN_PATH = /(taplist|shared-recipes|sponsor\/analytics|rapt\/stream)\/[^\s/?#"':).[\]]+(?=$|[\s/?#"':)])/g;

export function cleanText(value: string): string {
  return value
    // The part after "?" can hold keys. The line and column at the end of a stack line stay.
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*?((?::\d+){0,2})(?=[\s"')]|$)/g, "$1$2")
    .replace(KEY_IN_PATH, "$1/[hidden]")
    .replace(/[^\s"'<>()=:,;]+@[^\s"'<>()=:,;]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]*)?/g, "[token]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [token]")
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[A-Z])[\w-]{40,}/g, "[token]");
}

/** The address without the domain. Values are only kept when they can't be private. */
export function cleanAddress(href: string): string {
  let url: URL;
  try {
    url = new URL(href, "https://batchlogg.com");
  } catch {
    return "";
  }
  const query = [...url.searchParams]
    .map(([key, value]) => {
      const safe = !PRIVATE_KEY.test(key) && (UUID.test(value) || /^[\w-]{0,20}$/.test(value));
      return `${key}=${safe ? value : "[hidden]"}`;
    })
    .join("&");
  return cleanText(url.pathname) + (query ? `?${query}` : "");
}
