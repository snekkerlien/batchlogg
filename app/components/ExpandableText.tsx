"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

const COLLAPSED_HEIGHT = 184;
// Text only slightly taller than the limit is shown in full, so "Show more" always reveals a real amount.
const SHORT_TEXT_HEIGHT = 256;

// Cuts long text off with a fade and a "Show more" button. Short text is shown as it is.
export default function ExpandableText({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useTranslation();
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const cutOff = isLong && !expanded;

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const measure = () => setIsLong(content.offsetHeight > SHORT_TEXT_HEIGHT);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  function toggle() {
    setExpanded(!expanded);
    // Closing long text from the bottom would otherwise leave the reader far down the page.
    if (expanded && rootRef.current && rootRef.current.getBoundingClientRect().top < 0) {
      requestAnimationFrame(() => rootRef.current?.scrollIntoView({ block: "start" }));
    }
  }

  return (
    <div ref={rootRef} className="scroll-mt-24">
      <div
        id={id}
        // Tabbing to a link in the hidden part opens the text.
        onFocus={(event) => {
          if (
            cutOff &&
            // The browser may already have scrolled the cut-off text to the link.
            (event.currentTarget.scrollTop > 0 ||
              event.target.getBoundingClientRect().bottom >
                event.currentTarget.getBoundingClientRect().bottom)
          ) {
            setExpanded(true);
          }
        }}
        style={
          expanded
            ? undefined
            : {
                maxHeight: isLong ? COLLAPSED_HEIGHT : SHORT_TEXT_HEIGHT,
                overflow: "hidden",
                maskImage: isLong ? "linear-gradient(to bottom, black 55%, transparent)" : undefined,
              }
        }
      >
        <div ref={contentRef} className="break-words">{children}</div>
      </div>
      {isLong && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          aria-label={`${expanded ? t("Show less") : t("Show more")}: ${t(label)}`}
          onClick={(event) => {
            event.stopPropagation();
            toggle();
          }}
          className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-green-300 transition-colors hover:bg-white/10"
        >
          {expanded ? t("Show less") : t("Show more")}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}
    </div>
  );
}
