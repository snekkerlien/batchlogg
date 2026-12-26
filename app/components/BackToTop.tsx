"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { getReducedMotionPreference } from "@/lib/accessibility/reducedMotion";

const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);

/** A way back up from the bottom of long pages. Only for phones, where scrolling back is slow. */
export default function BackToTop() {
  const { t } = useTranslation();
  const [isLong, setIsLong] = useState(false);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => {
    // Pages grow while they load. The button's own height is too small to change the answer back and forth.
    const measure = () => setIsLong(document.documentElement.scrollHeight > window.innerHeight * 2);
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      observer.disconnect();
      stop.current?.();
    };
  }, []);

  function goUp() {
    document.getElementById("main-content")?.focus({ preventScroll: true });
    if (getReducedMotionPreference()) {
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    stop.current?.();
    const from = window.scrollY;
    const start = performance.now();
    let frame = 0;
    let done = 0;
    const end = () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
      window.removeEventListener("wheel", end);
      window.removeEventListener("touchstart", end);
      stop.current = null;
    };
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 1100));
      window.scrollTo({ top: from * (1 - ease(progress)), behavior: "instant" });
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    done = window.setTimeout(() => {
      // Also where the browser held the animation back.
      window.scrollTo({ top: 0, behavior: "instant" });
      end();
    }, 1500);
    // Whoever touches the screen on the way wants to stop there.
    window.addEventListener("wheel", end, { passive: true });
    window.addEventListener("touchstart", end, { passive: true });
    stop.current = end;
  }

  return (
    isLong && (
      <div className="flex justify-center pb-8 md:hidden">
        <button type="button" onClick={goUp} className="group flex flex-col items-center gap-2.5 font-semibold text-white">
          <span aria-hidden="true" className="relative flex h-16 w-16 items-center justify-center rounded-full border border-green-300/40 bg-gradient-to-t from-green-600/60 via-green-500/20 to-white/10 shadow-[inset_0_2px_6px_rgb(255_255_255/25%),0_6px_24px_rgb(0_0_0/50%)] transition-transform duration-200 group-active:scale-90">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className="back-to-top-arrow relative h-7 w-7">
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </span>
          {t("Back to top")}
        </button>
      </div>
    )
  );
}
