import { createClient } from "@supabase/supabase-js";
import { cleanText } from "./clean";

const SAVE_AGAIN_MS = 60_000;

function client() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

/**
 * Next.js only shows visitors a code when a page fails on the server, and logs the error itself with
 * console.error. This saves those errors, so a bug report with the code can show what happened.
 */
export function saveServerErrors(save = async (row: Record<string, string>) => {
  const { error } = await client().from("server_errors").upsert(row);
  if (error) throw new Error(error.message);
}) {
  const logError = console.error;
  const saved = new Map<string, number>();

  console.error = (...values: unknown[]) => {
    logError(...values);
    const error = values[0] as { digest?: unknown; message?: unknown; stack?: unknown } | null | undefined;
    const digest = typeof error === "object" ? error?.digest : undefined;
    // Codes that are not numbers are used by Next.js for redirects and pages that are not found.
    if (typeof digest !== "string" || !/^\d+$/.test(digest)) return;
    if (Date.now() - (saved.get(digest) ?? 0) < SAVE_AGAIN_MS) return;
    if (saved.size > 500) saved.clear();
    saved.set(digest, Date.now());

    const work = save({
      digest,
      message: cleanText(String(error?.message ?? "Unknown error")).slice(0, 2000),
      stack: cleanText(String(error?.stack ?? "")).slice(0, 8000),
      seen_at: new Date().toISOString(),
    }).catch((saveError) => logError("Could not save a server error", saveError));
    // Vercel can pause the server when the page is sent. This makes it wait for the save.
    const vercel = (globalThis as any)[Symbol.for("@vercel/request-context")];
    vercel?.get?.()?.waitUntil?.(work);
  };
}
