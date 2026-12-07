"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslation } from "@/lib/i18n/useTranslation";

const NOTICE_GAP_PX = 12;

// The page's main "window" is the first large element with a backdrop blur inside main content.
function findPageWindow(banner: HTMLElement) {
  const main = document.querySelector("#main-content main") ?? document.querySelector("#main-content");
  if (!main) return null;
  for (const element of main.querySelectorAll<HTMLElement>("*")) {
    if (banner.contains(element)) continue;
    const style = getComputedStyle(element);
    const blur = style.backdropFilter;
    if (!blur || blur === "none" || style.position === "fixed") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width >= 240 && rect.height >= 120) return element;
  }
  return null;
}

export default function SiteStatusBanner() {
  const { t } = useTranslation();
  const pathname = usePathname();
  const [message, setMessage] = useState("");
  const bannerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const banner = bannerRef.current;
    if (!banner) return;

    let frame = 0;
    function position() {
      if (!banner) return;
      banner.style.transform = "";
      const target = findPageWindow(banner);
      if (!target) return;
      const free = target.getBoundingClientRect().top - banner.getBoundingClientRect().bottom;
      if (free > NOTICE_GAP_PX) banner.style.transform = `translateY(${Math.round(free - NOTICE_GAP_PX)}px)`;
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    }

    schedule();
    const timers = [150, 600, 1500].map((delay) => window.setTimeout(schedule, delay));
    const content = document.querySelector("#main-content");
    const observer = new ResizeObserver(schedule);
    if (content) observer.observe(content);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(window.clearTimeout);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [pathname, message]);

  useEffect(() => {
    let active = true;
    async function loadStatus() {
      try {
        const response = await fetch("/api/site-status");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load site status");
        if (active) setMessage(data.maintenanceNotice ?? "");
      } catch (error) {
        console.error("Could not load site status banner", error);
      }
    }
    void loadStatus();
    window.addEventListener("site-status-updated", loadStatus);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadStatus();
    };
    const interval = window.setInterval(refreshWhenVisible, 5 * 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.removeEventListener("site-status-updated", loadStatus);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  if (!message) return null;

  return (
    <aside
      ref={bannerRef}
      role="status"
      className="rounded-xl border border-green-300/20 bg-black/60 px-4 py-2 text-center text-sm text-green-100 backdrop-blur-md"
    >
      <span className="font-semibold">{t("Service notice:")}</span> {message}
    </aside>
  );
}
