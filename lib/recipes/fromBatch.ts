type BatchRecipeFields = {
  id: string;
  type: string;
  name: unknown;
  og: unknown;
  fg: unknown;
  abv: unknown;
  volume_l: unknown;
  honey_type: unknown;
  honey_amount: unknown;
  base_liquid: unknown;
  base_liquid_amount: unknown;
  fruits: unknown;
  juice_type: unknown;
  sugar_amount: unknown;
  malts: unknown;
  hops: unknown;
  dry_hops: unknown;
  boil_time: unknown;
  boil_volume_l: unknown;
  ibu: unknown;
  ebc: unknown;
  beer_subtype: unknown;
  beer_style: unknown;
  kit_url: unknown;
  ingredients: unknown;
  steps: unknown;
  yeast: unknown;
  yeast_package_count: unknown;
  yeasts?: unknown;
  brew_process?: unknown;
  additives: unknown;
  full_process: unknown;
  notes: unknown;
  secondary_startdate: unknown;
  secondary_additions: unknown;
  secondary_notes: unknown;
};

export function recipeFromBatch(
  batch: BatchRecipeFields,
  userId: string,
  notesLog: unknown[]
) {
  return {
    user_id: userId,
    batch_id: batch.id,
    type: batch.type,
    name: batch.name,
    og: batch.og,
    fg: batch.fg,
    abv: batch.abv,
    volume: batch.volume_l,
    honey_type: batch.honey_type,
    honey_amount: batch.honey_amount,
    base_liquid: batch.base_liquid,
    base_liquid_amount: batch.base_liquid_amount,
    fruits: batch.fruits,
    juice_type: batch.juice_type,
    sugar_amount: batch.sugar_amount,
    malts: batch.malts,
    hops: batch.hops,
    dry_hops: batch.dry_hops,
    boil_time: batch.boil_time,
    boil_volume: batch.boil_volume_l,
    ibu: batch.ibu,
    ebc: batch.ebc,
    ingredients: batch.type === "Beer"
      ? {
          beer_subtype: batch.beer_subtype,
          beer_style: batch.beer_style,
          kit_url: batch.kit_url,
        }
      : batch.ingredients,
    steps: batch.steps,
    yeast: batch.yeast,
    yeast_package_count: batch.yeast_package_count,
    // Left out for one yeast, where the text is enough.
    ...(batch.yeasts ? { yeasts: batch.yeasts } : {}),
    ...(batch.brew_process ? { brew_process: batch.brew_process } : {}),
    additives: batch.additives,
    full_process: batch.full_process,
    notes: batch.notes,
    had_secondary: Boolean(batch.secondary_startdate),
    secondary_additions: batch.secondary_additions,
    secondary_notes: batch.secondary_notes,
    notes_log: notesLog,
    is_public: false,
  };
}

export function isFinishedBatch(batch: { status?: unknown; finished_date?: unknown }) {
  return Boolean(batch.finished_date) ||
    ["finished", "avsluttet", "ferdig"].includes(String(batch.status ?? "").toLowerCase());
}
