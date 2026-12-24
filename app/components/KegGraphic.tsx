"use client";

import { useId } from "react";

export const DEFAULT_BEER_COLOR = "#D9921E";

export default function KegGraphic({ percent, color, label }: { percent: number; color: string; label: string }) {
  const clipId = useId();
  const liquidTop = 14 + (66 * (100 - percent)) / 100;
  return (
    <svg role="img" aria-label={label} viewBox="0 0 64 88" className="h-20 w-14 shrink-0">
      <defs>
        <clipPath id={clipId}>
          <rect x="10" y="12" width="44" height="70" rx="7" />
        </clipPath>
      </defs>
      <rect x="22" y="2" width="20" height="8" rx="2" className="fill-zinc-500" />
      <rect x="29" y="0" width="6" height="4" rx="1" className="fill-zinc-400" />
      <rect x="10" y="12" width="44" height="70" rx="7" className="fill-zinc-800/80" />
      <g clipPath={`url(#${clipId})`}>
        <rect x="10" y={liquidTop} width="44" height={82 - liquidTop} fill={color} opacity="0.92" />
        {percent > 2 && (
          <rect x="10" y={liquidTop} width="44" height="3" fill="#FFF8E7" opacity="0.75" />
        )}
      </g>
      <rect x="10" y="12" width="44" height="70" rx="7" fill="none" className="stroke-zinc-300/70" strokeWidth="2" />
      <line x1="10" y1="30" x2="54" y2="30" className="stroke-zinc-300/35" strokeWidth="2" />
      <line x1="10" y1="64" x2="54" y2="64" className="stroke-zinc-300/35" strokeWidth="2" />
      <rect x="16" y="15" width="4" height="62" rx="2" fill="#FFFFFF" opacity="0.08" />
    </svg>
  );
}
