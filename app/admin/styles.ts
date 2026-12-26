// The look every admin page shares.
const base = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

export const button = `${base} border-white/20 bg-white/10 hover:bg-white/20`;
export const primaryButton = `${base} border-green-500/60 bg-green-700 text-white hover:bg-green-600`;
export const greenButton = `${base} border-green-400/40 bg-green-500/10 text-green-200 hover:bg-green-500/20`;
export const amberButton = `${base} border-amber-300/30 bg-amber-300/10 text-amber-100 hover:bg-amber-300/20`;
export const dangerButton = `${base} border-red-400/40 bg-red-500/10 text-red-200 hover:bg-red-500/20`;

export const field = "min-h-11 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-base text-white outline-none transition placeholder:text-white/40 focus:border-green-400/50 disabled:opacity-50";
export const fieldLabel = "block text-sm font-medium text-white/75";

export const heading = "mb-3 text-lg font-semibold text-green-300";
const surface = "rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02]";
export const panel = `${surface} p-5 sm:p-6`;
/** Rows joined in one box. */
export const list = `divide-y divide-white/10 overflow-hidden ${surface}`;
/** Figures joined in one box. Every cell draws its right and bottom line; the outer ones are cut off. */
export const figures = `grid overflow-hidden ${surface}`;
export const figure = "-mb-px -mr-px min-w-0 border-b border-r border-white/10 p-4";
export const empty = "py-8 text-center text-white/60";

export const badge = "inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold";
export const tones = {
  plain: "border-white/20 bg-white/10 text-white/85",
  green: "border-green-400/30 bg-green-500/10 text-green-200",
  amber: "border-amber-300/40 bg-amber-300/10 text-amber-200",
  red: "border-red-400/40 bg-red-400/10 text-red-200",
  blue: "border-blue-400/30 bg-blue-400/10 text-blue-200",
};
export const pill = (on: boolean) =>
  `inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold transition ${
    on ? "border-green-400/50 bg-green-500/20 text-green-100" : "border-white/15 bg-white/[0.06] text-white/75 hover:border-white/30 hover:bg-white/10"
  }`;

export const alert = "mb-5 rounded-lg border border-red-400/30 bg-red-900/20 p-3 text-sm text-red-200";
export const notice = "mb-5 rounded-lg border border-green-400/30 bg-green-900/20 p-3 text-sm text-green-100";
