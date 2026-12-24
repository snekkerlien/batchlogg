import { useId } from "react";
import { ACHIEVEMENT_SYMBOLS } from "./achievementSymbols";

export type AchievementCategory = "Brewing" | "Recipe craft" | "Sharing" | "Community" | "Ratings";

// A light and a deep color for each category.
const COLORS: Record<AchievementCategory, [string, string]> = {
  Brewing: ["#fcd34d", "#f97316"],
  "Recipe craft": ["#6ee7b7", "#0d9488"],
  Sharing: ["#d8b4fe", "#7c3aed"],
  Community: ["#7dd3fc", "#2563eb"],
  Ratings: ["#fda4af", "#e11d48"],
};
const LOCKED_COLORS: [string, string] = ["#a3a3a3", "#737373"];

// The edge of a bottle cap, with one tooth for each achievement in a category.
const TEETH = 20;
const TOOTH_PATHS = Array.from({ length: TEETH }, (_, tooth) => {
  const center = ((tooth + 0.5) / TEETH) * 2 * Math.PI - Math.PI / 2;
  const reach = (Math.PI / TEETH) * 0.86;
  const steps = 14;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const offset = -reach + (step / steps) * 2 * reach;
    const radius = 44.2 + 2.6 * Math.cos(TEETH * offset);
    const x = 50 + radius * Math.cos(center + offset);
    const y = 50 + radius * Math.sin(center + offset);
    return `${step ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join("");
});

export default function AchievementIcon({
  name,
  category,
  tier,
  unlocked,
  className = "h-14 w-14",
}: {
  name: string;
  category: AchievementCategory;
  // Place in the category, from 1. That many teeth are lit.
  tier: number;
  unlocked: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const [light, deep] = unlocked ? COLORS[category] : LOCKED_COLORS;
  const [shape, lines] = ACHIEVEMENT_SYMBOLS[name];
  const symbolColor = `url(#${id}-symbol)`;
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`${className} block shrink-0 ${unlocked ? "" : "opacity-60"}`}
    >
      <defs>
        <linearGradient id={`${id}-symbol`} gradientUnits="userSpaceOnUse" x1="8" y1="8" x2="40" y2="40">
          <stop stopColor={light} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop stopColor={deep} stopOpacity={unlocked ? 0.45 : 0.15} />
          <stop offset="1" stopColor={deep} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill={`url(#${id}-glow)`} />
      <path d={TOOTH_PATHS.slice(tier).join("")} stroke="#fff" strokeOpacity="0.16" strokeWidth="3" />
      <path d={TOOTH_PATHS.slice(0, tier).join("")} stroke={light} strokeWidth="3" />
      <g transform="translate(20 20) scale(1.25)" stroke={symbolColor} strokeWidth="2.6">
        <path d={shape} fill={symbolColor} fillOpacity="0.22" />
        <path d={lines} />
      </g>
    </svg>
  );
}
