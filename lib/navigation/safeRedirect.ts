const BASE = "https://batchlogg.invalid";

/** Returns a path on this site, or the fallback when the address could lead somewhere else. */
export function getSafeRedirect(value: string | null | undefined, fallback = "/dashboard") {
  if (!value || !value.startsWith("/")) return fallback;
  try {
    // Browsers read "//host", "/\\host" and "/<tab>/host" as other sites, so the parsed address decides.
    const url = new URL(value, BASE);
    if (url.origin !== BASE || url.pathname.startsWith("//")) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
