export const MAX_BREW_DAY_INVITEES = 20;
export const FREE_MAX_BREW_DAY_INVITEES = 3;

export function parseBrewDayStart(startsAt: unknown, now = Date.now()): string | null {
  if (typeof startsAt !== "string") return null;
  const startTime = Date.parse(startsAt);
  if (!Number.isFinite(startTime) || startTime < now - 60_000) return null;
  return new Date(startTime).toISOString();
}

/** A Brew Day stays open from its start until the host ends it (ends_at is null while open). */
export function isBrewDayLive(
  startsAt: string,
  endsAt: string | null,
  now = Date.now()
) {
  const startTime = Date.parse(startsAt);
  if (!Number.isFinite(startTime) || now < startTime) return false;
  if (endsAt === null) return true;
  const endTime = Date.parse(endsAt);
  return Number.isFinite(endTime) && now < endTime;
}

/** Planned or in progress. The free plan includes hosting one of these at a time. */
export function isBrewDayOpen(endsAt: string | null, now = Date.now()) {
  return endsAt === null || Date.parse(endsAt) > now;
}

/** Recipe columns frozen into a Brew Day so every crew member sees the complete, type-specific recipe. */
export const BREW_DAY_RECIPE_FIELDS = [
  "name",
  "type",
  "og",
  "fg",
  "abv",
  "volume",
  "ibu",
  "ebc",
  "ingredients",
  "malts",
  "hops",
  "dry_hops",
  "boil_time",
  "boil_volume",
  "yeast",
  "yeast_package_count",
  "yeasts",
  "brew_process",
  "honey_type",
  "honey_amount",
  "base_liquid",
  "base_liquid_amount",
  "fruits",
  "juice_type",
  "sugar_amount",
  "steps",
  "additives",
  "full_process",
  "had_secondary",
  "secondary_additions",
  "secondary_notes",
  "notes",
] as const;

export function brewDayRecipeSnapshot(recipe: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(BREW_DAY_RECIPE_FIELDS.map((field) => [field, recipe[field] ?? null]));
}

/** Older Brew Days stored a partial snapshot; fill only the fields they never captured. */
export function completeBrewDaySnapshot(
  snapshot: unknown,
  recipe: Record<string, unknown> | null
): Record<string, unknown> {
  const current =
    snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
      ? (snapshot as Record<string, unknown>)
      : {};
  if (!recipe) return current;
  return { ...brewDayRecipeSnapshot(recipe), ...current };
}

export function brewDaySnapshotIsIncomplete(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return true;
  return BREW_DAY_RECIPE_FIELDS.some((field) => !(field in snapshot));
}

const BATCH_FORM_ROUTES: Record<string, string> = {
  beer: "beer",
  braggot: "braggot",
  cider: "cider",
  mead: "mead",
  other: "other",
  seltzer: "hard%20seltzer",
  "hard seltzer": "hard%20seltzer",
  wine: "wine",
};

/** Path of the prefilled new-batch form for a Brew Day recipe, or null when the type has no form. */
export function brewDayBatchFormPath(
  vesselId: string,
  recipeType: unknown,
  recipeId: string,
  eventId: string
): string | null {
  const route = BATCH_FORM_ROUTES[String(recipeType ?? "").trim().toLowerCase()];
  if (!route) return null;
  const query = new URLSearchParams({ recipe: recipeId, brew_day: eventId });
  return `/kar/${encodeURIComponent(vesselId)}/new/${route}?${query.toString()}`;
}

export const IMPORTABLE_BREW_DAY_TYPES = ["note", "tasting_note", "measurement", "photo"] as const;
export type ImportableBrewDayType = (typeof IMPORTABLE_BREW_DAY_TYPES)[number];

const IMPORT_ICONS: Record<ImportableBrewDayType, string> = {
  note: "💬",
  tasting_note: "👅",
  measurement: "📏",
  photo: "📸",
};

/** Batch note text for an imported Brew Day item, keeping who wrote it. */
export function brewDayImportNote(
  type: ImportableBrewDayType,
  username: string,
  content: string | null
) {
  const text = type === "photo" ? "" : (content ?? "").trim();
  return `${IMPORT_ICONS[type]} ${username}${text ? `: ${text}` : ""}`.slice(0, 2000);
}

/** Language-neutral summary note for the first import from a Brew Day. */
export function brewDaySummaryNote(
  title: string,
  crew: string[],
  startsAt: string,
  endsAt: string | null
) {
  const parts = [`🍻 ${title}`];
  if (crew.length) parts.push(`👥 ${crew.join(", ")}`);
  const start = Date.parse(startsAt);
  const end = endsAt ? Date.parse(endsAt) : NaN;
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    const minutes = Math.round((end - start) / 60_000);
    parts.push(`⏱️ ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`);
  }
  return parts.join(" · ").slice(0, 2000);
}

export function validInviteeIds(value: unknown, hostId: string): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_BREW_DAY_INVITEES) return null;
  const ids = new Set<string>();
  for (const id of value) {
    if (
      typeof id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
      id === hostId
    ) {
      return null;
    }
    ids.add(id);
  }
  return [...ids];
}
