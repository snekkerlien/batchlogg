/**
 * Runs `refresh` every `ms` while someone can see the page, and at once when they come back to it.
 * Each refresh is a request to Vercel, so a page left open in the background must not send any.
 * Returns the cleanup for useEffect.
 */
export function refreshWhileVisible(refresh: () => unknown, ms: number): () => void {
  const run = () => {
    if (document.visibilityState === "visible") void refresh();
  };
  const interval = window.setInterval(run, ms);
  document.addEventListener("visibilitychange", run);
  return () => {
    window.clearInterval(interval);
    document.removeEventListener("visibilitychange", run);
  };
}
