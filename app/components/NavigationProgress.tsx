"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useSearchParams } from "next/navigation";

const START_EVENT = "batchlogg-navigation-start";
// Gives up when the new page never comes, for example because a click was cancelled.
const GIVE_UP_MS = 20_000;

/** Links show the line by themselves. Call this when a button opens another page. */
export function showNavigationProgress() {
  window.dispatchEvent(new Event(START_EVENT));
}

/** A thin line at the top from the click until the next page is there, so the click is seen at once. */
export default function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    setNavigating(false);
  }, [pathname, search]);

  useEffect(() => {
    function start() {
      setNavigating(true);
    }
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link || !link.href || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const url = new URL(link.href);
      const isOtherPage = url.pathname !== window.location.pathname || url.search !== window.location.search;
      if (url.origin === window.location.origin && isOtherPage && !url.pathname.startsWith("/api/")) start();
    }
    // Capturing, since Next.js cancels the click to open the page itself.
    document.addEventListener("click", onClick, true);
    window.addEventListener(START_EVENT, start);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener(START_EVENT, start);
    };
  }, []);

  useEffect(() => {
    if (!navigating) return;
    const timer = window.setTimeout(() => setNavigating(false), GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [navigating]);

  return navigating ? createPortal(<div aria-hidden="true" className="navigation-progress" />, document.body) : null;
}
