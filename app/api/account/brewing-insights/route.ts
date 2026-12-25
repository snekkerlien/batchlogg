import { NextResponse } from "next/server";
import {
  calculateBrewingInsights,
  type BrewingInsightBatch,
} from "@/lib/brewing/brewingInsights";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH_FIELDS =
  "id, name, type, startdato, volume_l, recipe_id, recipe_snapshot, yeast, yeasts, malts, hops, dry_hops, ingredients, fruits, honey_type, juice_type, base_liquid";
const FALLBACK_BATCH_FIELDS =
  "id, name, type, startdato, volume_l, yeast, yeasts, malts, hops, ingredients, fruits";
const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"]);

export async function GET() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let batches: BrewingInsightBatch[] | null = null;
  let batchesError: { code?: string | null; message: string } | null = null;
  const primaryBatchQuery = await serviceRole
    .from("batches")
    .select(BATCH_FIELDS)
    .eq("user_id", user.id)
    .order("startdato", { ascending: true })
    .limit(5000);

  if (!primaryBatchQuery.error) {
    batches = primaryBatchQuery.data;
  } else if (MISSING_COLUMN_CODES.has(primaryBatchQuery.error.code ?? "")) {
    console.warn("Optional batch fields are unavailable for brewing insights.");
    const fallbackBatchQuery = await serviceRole
      .from("batches")
      .select(FALLBACK_BATCH_FIELDS)
      .eq("user_id", user.id)
      .order("startdato", { ascending: true })
      .limit(5000);
    if (fallbackBatchQuery.error) batchesError = fallbackBatchQuery.error;
    else batches = fallbackBatchQuery.data;
  } else {
    batchesError = primaryBatchQuery.error;
  }

  if (batchesError) {
    console.error("Could not load batches for brewing insights", batchesError);
    return NextResponse.json(
      { error: "Could not load brewing insights" },
      { status: 500 }
    );
  }

  let ratingsAvailable = true;
  const batchIds = (batches ?? []).map((batch) => batch.id);
  let ratingsQuery = serviceRole
    .from("batches")
    .select("id, rating")
    .eq("user_id", user.id);
  ratingsQuery = batchIds.length
    ? ratingsQuery.in("id", batchIds)
    : ratingsQuery.limit(1);
  const { data: ratings, error: ratingsError } = await ratingsQuery;
  if (ratingsError && MISSING_COLUMN_CODES.has(ratingsError.code ?? "")) {
    ratingsAvailable = false;
    console.warn("Batch rating fields are unavailable for brewing insights.");
  } else if (ratingsError) {
    console.error("Could not load batch ratings for brewing insights", ratingsError);
    return NextResponse.json(
      { error: "Could not load brewing insights" },
      { status: 500 }
    );
  }
  const ratingsByBatchId = new Map(
    (ratings ?? []).map((row) => [row.id, row.rating])
  );
  const batchesWithRatings = (batches ?? []).map((batch) => ({
    ...batch,
    rating: ratingsByBatchId.get(batch.id) ?? null,
  }));

  const { data: recipes, error: recipesError } = await serviceRole
    .from("recipes")
    .select("id, name")
    .eq("user_id", user.id)
    .limit(5000);
  if (recipesError) {
    console.error("Could not load recipes for brewing insights", recipesError);
    return NextResponse.json(
      { error: "Could not load brewing insights" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    insights: calculateBrewingInsights(batchesWithRatings, recipes ?? []),
    ratingsAvailable,
  });
}
