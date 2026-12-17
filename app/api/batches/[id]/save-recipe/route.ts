import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { isFinishedBatch, recipeFromBatch } from "@/lib/recipes/fromBatch";
import { FREE_RECIPE_LIMIT, getRecipeLimitStatus, recipeLimitError } from "@/lib/recipes/limits";
import { copyBatchLabelDesignToRecipe } from "@/lib/labels/labelDesigns";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.id)) {
    return NextResponse.json({ error: "Invalid batch ID" }, { status: 400 });
  }

  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data: batch, error: batchError } = await supabase
    .from("batches")
    .select("*")
    .eq("id", params.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (batchError) {
    console.error("Could not load batch for recipe", batchError);
    return NextResponse.json({ error: "Could not load this batch." }, { status: 500 });
  }
  if (!batch) {
    return NextResponse.json({ error: "Batch not found" }, { status: 404 });
  }
  if (!isFinishedBatch(batch)) {
    return NextResponse.json({ error: "Only finished batches can be saved as recipes." }, { status: 409 });
  }

  const { data: existing, error: existingError } = await supabase
    .from("recipes")
    .select("id")
    .eq("user_id", user.id)
    .eq("batch_id", batch.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existingError) {
    console.error("Could not check for a recipe saved from batch", existingError);
    return NextResponse.json({ error: "Could not check for a saved recipe." }, { status: 500 });
  }
  if (existing) {
    let warning: string | undefined;
    try {
      await copyBatchLabelDesignToRecipe(serviceRole, batch.id, existing.id, user.id);
    } catch (error) {
      console.error("Recipe exists but its batch label design could not be transferred", error);
      warning = "Recipe saved, but its label design could not be transferred. You can upload it from the recipe page.";
    }
    return NextResponse.json({ recipeId: existing.id, alreadySaved: true, warning });
  }

  let limitStatus: Awaited<ReturnType<typeof getRecipeLimitStatus>>;
  try {
    limitStatus = await getRecipeLimitStatus(serviceRole, user.id);
  } catch (error) {
    console.error("Could not verify batch recipe limit", error);
    return NextResponse.json({ error: "Could not verify your recipe limit. Please try again." }, { status: 500 });
  }
  if (!limitStatus.isPremium && recipeLimitError(limitStatus.count)) {
    return NextResponse.json({ error: "recipe_limit", recipeLimit: FREE_RECIPE_LIMIT }, { status: 403 });
  }

  const { data: notes, error: notesError } = await supabase
    .from("batch_notes")
    .select("*")
    .eq("batch_id", batch.id)
    .order("created_at", { ascending: true });
  if (notesError) {
    console.error("Could not load batch notes for recipe", notesError);
    return NextResponse.json({ error: "Could not load batch notes." }, { status: 500 });
  }

  const { data: recipe, error: recipeError } = await supabase
    .from("recipes")
    .insert(recipeFromBatch(batch, user.id, notes ?? []))
    .select("id")
    .single();
  if (recipeError) {
    console.error("Could not save batch as recipe", recipeError);
    if (recipeError.code === "23514" && recipeError.message.includes("Free accounts can save")) {
      return NextResponse.json({ error: "recipe_limit", recipeLimit: FREE_RECIPE_LIMIT }, { status: 403 });
    }
    return NextResponse.json({ error: "Could not save this batch as a recipe." }, { status: 500 });
  }
  if (!recipe) {
    console.error("Saved batch recipe could not be verified");
    return NextResponse.json({ error: "Could not save this batch as a recipe." }, { status: 500 });
  }

  let warning: string | undefined;
  try {
    await copyBatchLabelDesignToRecipe(serviceRole, batch.id, recipe.id, user.id);
  } catch (error) {
    console.error("Recipe was saved but its batch label design could not be transferred", error);
    warning = "Recipe saved, but its label design could not be transferred. You can upload it from the recipe page.";
  }

  let linked = false;
  if (!batch.recipe_id && !batch.recipe_snapshot) {
    const { data: linkedBatch, error: linkError } = await supabase
      .from("batches")
      .update({ recipe_id: recipe.id })
      .eq("id", batch.id)
      .eq("user_id", user.id)
      .is("recipe_id", null)
      .select("id")
      .maybeSingle();
    if (linkError) {
      console.error("Recipe was saved but could not be linked to batch", linkError);
      return NextResponse.json({
        recipeId: recipe.id,
        warning,
        error: "Recipe saved, but it could not be linked to the batch.",
      }, { status: 500 });
    }
    linked = Boolean(linkedBatch);
  }

  return NextResponse.json({ recipeId: recipe.id, linked, warning }, { status: 201 });
}
