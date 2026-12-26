"use client";

import { useId, type ReactNode } from "react";
import FermentationBubbles from "@/app/components/FermentationBubbles";

export type LiquidColor = { light: string; dark: string };

function VesselDrawing({ liquidColor }: { liquidColor?: LiquidColor }) {
  const gradientId = useId();
  return (
    <div className="relative">
      <svg
        aria-hidden="true"
        viewBox="0 0 120 170"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-40 w-auto text-zinc-300"
      >
        {/* Airlock and lid */}
        <path d="M60 22V9h10v7" />
        <path d="M48 28v-6h24v6" />
        <path d="M22 42c0-9 14-14 38-14s38 5 38 14" fill="currentColor" fillOpacity="0.08" />
        {/* Body and cone */}
        {liquidColor && (
          <>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={liquidColor.light} />
              <stop offset="100%" stopColor={liquidColor.dark} />
            </linearGradient>
            <path d="M22 56h76v48l-30 34H52l-30-34z" fill={`url(#${gradientId})`} fillOpacity="0.8" stroke="none" />
          </>
        )}
        <path d="M22 42v62l30 34h16l30-34V42z" fill="currentColor" fillOpacity="0.05" />
        <path d="M22 42h76M22 104h76" strokeOpacity="0.45" />
        <path d="M34 54v36" strokeOpacity="0.3" />
        {/* Level marks */}
        <path d="M90 58h-7M90 70h-11M90 82h-7M90 94h-11" strokeOpacity="0.45" strokeWidth="2" />
        {/* Valve and legs */}
        <path d="M60 138v9M53 147h14" />
        <path d="M26 109v53M94 109v53M20 162h12M88 162h12" strokeOpacity="0.7" />
      </svg>
      {liquidColor && (
        <div className="absolute bottom-[36%] left-[21%] right-[21%] top-[34%]">
          <FermentationBubbles count={5} />
        </div>
      )}
    </div>
  );
}

/** The top of a vessel's page: which vessel it is, what is in it, and what to do with it. */
export default function VesselHero({
  status,
  title,
  titleAction,
  batchName,
  brewType,
  description,
  liquidColor,
  children,
}: {
  status: string;
  title: string;
  /** A small button to the right of the title. */
  titleAction?: ReactNode;
  batchName?: string;
  /** What is brewing, with the colour and icon of its type. */
  brewType?: { label: string; detail?: string; icon: string; color: string };
  description?: string;
  /** Fills the drawing. Left out for an empty vessel. */
  liquidColor?: LiquidColor;
  /** Buttons. */
  children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="vessel-title"
      className="mb-6 flex flex-col items-center gap-6 rounded-2xl border border-white/10 bg-gradient-to-b from-green-500/10 to-white/[0.03] p-6 text-center sm:flex-row sm:gap-10 sm:p-8 sm:text-left"
    >
      <div className="shrink-0 sm:pl-4"><VesselDrawing liquidColor={liquidColor} /></div>
      <div className="w-full min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
        {brewType && (
          <span
            className="inline-flex items-center gap-1.5 rounded-full border bg-black/30 px-3 py-1 text-sm font-bold"
            style={{ borderColor: brewType.color, color: brewType.color }}
          >
            <span aria-hidden="true">{brewType.icon}</span>
            <span>
              {brewType.label}
              {brewType.detail && <span className="font-semibold text-white/85"> · {brewType.detail}</span>}
            </span>
          </span>
        )}
        <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/30 px-3 py-1 text-xs font-semibold text-white/75">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-green-500" />
          {status}
        </span>
        </div>
        <div className="mt-3 flex items-center justify-center gap-2 sm:justify-start">
        <h1 id="vessel-title" className="min-w-0 break-words text-3xl font-bold leading-tight text-green-300 sm:text-4xl">
          {title}
        </h1>
        {titleAction}
        </div>
        {batchName && <p className="mt-1 break-words text-lg font-semibold text-white">{batchName}</p>}
        {description && <p className="mt-2 text-white/70">{description}</p>}
        {children && (
          <div className="mt-5 flex flex-wrap justify-center gap-3 empty:hidden sm:justify-start">{children}</div>
        )}
      </div>
    </section>
  );
}
