/** One colour per brew type, shared by the profile charts and the vessel drawing. */
export type BrewTypeTone = { light: string; dark: string; glow: string; icon: string };

export const BREW_TYPE_TONES: Record<string, BrewTypeTone> = {
  Beer: { light: "#fde68a", dark: "#d97706", glow: "#f59e0b", icon: "🍺" },
  Mead: { light: "#fcd34d", dark: "#b45309", glow: "#fbbf24", icon: "🍯" },
  Wine: { light: "#fb7185", dark: "#881337", glow: "#e11d48", icon: "🍷" },
  Cider: { light: "#bef264", dark: "#4d7c0f", glow: "#84cc16", icon: "🍏" },
  Braggot: { light: "#fdba74", dark: "#9a3412", glow: "#f97316", icon: "🍻" },
  "Hard Seltzer": { light: "#67e8f9", dark: "#0e7490", glow: "#06b6d4", icon: "🫧" },
  Seltzer: { light: "#67e8f9", dark: "#0e7490", glow: "#06b6d4", icon: "🫧" },
  Vegetables: { light: "#86efac", dark: "#15803d", glow: "#22c55e", icon: "🥬" },
  Other: { light: "#c4b5fd", dark: "#5b21b6", glow: "#8b5cf6", icon: "🧪" },
};

export function brewTypeTone(type: string | null | undefined): BrewTypeTone {
  return BREW_TYPE_TONES[type?.trim() ?? ""] ?? BREW_TYPE_TONES.Other;
}
