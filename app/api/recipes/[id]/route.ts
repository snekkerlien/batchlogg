import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabaseServer } from "../../../../lib/supabase/supabaseServerFinal";
import { findLabelFiles, removeDeletedLabelFiles } from "@/lib/labels/labelDesigns";
import { recipeOwnerFilter } from "../../../../lib/recipes/ownership";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  const { supabase } = supabaseServer();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json({ error: "Ikke innlogget" }, { status: 401 });
  }

  const [ownerColumn, ownerId] = recipeOwnerFilter(user.id);
  const { data: recipe, error } = await supabase
    .from("recipes")
    .select(
      "id, type, name, volume, og, honey_type, honey_amount, base_liquid, base_liquid_amount, fruits, juice_type, sugar_amount, malts, hops, dry_hops, boil_time, boil_volume, yeast, yeast_package_count, yeasts, brew_process, additives, full_process, notes, ingredients, steps, had_secondary, secondary_additions, secondary_notes, copyright_free, created_at"
    )
    .eq("id", params.id)
    .eq(ownerColumn, ownerId)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Kunne ikke hente oppskriften" },
      { status: 500 }
    );
  }

  if (!recipe) {
    return NextResponse.json({ error: "Oppskrift ikke funnet" }, { status: 404 });
  }

  return NextResponse.json({ recipe });
}

/* -----------------------------
   DELETE – slett oppskrift
----------------------------- */
export async function DELETE(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const recipeId = params.id;
    const cookieStore = cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value;
          },
          set(name: string, value: string, options: any) {
            cookieStore.set({ name, value, ...options });
          },
          remove(name: string, options: any) {
            cookieStore.set({ name, value: "", ...options });
          },
        },
      }
    );

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Ikke innlogget" }, { status: 401 });
    }

    const [ownerColumn, ownerId] = recipeOwnerFilter(user.id);
    const { serviceRole } = supabaseServer();
    const labelFiles = await findLabelFiles(serviceRole, "recipe", [recipeId]);
    const { data, error } = await supabase
      .from("recipes")
      .delete()
      .eq("id", recipeId)
      .eq(ownerColumn, ownerId)
      .select()
      .single();

    if (error) {
      console.error("DELETE recipe error:", error);
      return NextResponse.json(
        { error: "Kunne ikke slette oppskriften", details: error.message },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Oppskrift ikke funnet" },
        { status: 404 }
      );
    }

    await removeDeletedLabelFiles(serviceRole, "recipe", labelFiles);

    return NextResponse.json({ success: true, deleted: data });
  } catch (err: any) {
    console.error("RECIPES DELETE ERROR:", err);
    return NextResponse.json(
      { error: "Serverfeil", details: err.message },
      { status: 500 }
    );
  }
}

/* -----------------------------
   PATCH – oppdater oppskrift
----------------------------- */
export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const recipeId = params.id;
    const cookieStore = cookies();
    const body = await req.json();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value;
          },
          set(name: string, value: string, options: any) {
            cookieStore.set({ name, value, ...options });
          },
          remove(name: string, options: any) {
            cookieStore.set({ name, value: "", ...options });
          },
        },
      }
    );

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Ikke innlogget" }, { status: 401 });
    }

    if (
      body.copyright_free !== undefined &&
      typeof body.copyright_free !== "boolean"
    ) {
      return NextResponse.json(
        { error: "Copyright-free status must be true or false." },
        { status: 400 }
      );
    }

    if (body.copyright_free !== undefined) {
      const [ownerColumn, ownerId] = recipeOwnerFilter(user.id);
      const { data: recipe, error: recipeError } = await supabase
        .from("recipes")
        .select("source_recipe_id")
        .eq("id", recipeId)
        .eq(ownerColumn, ownerId)
        .maybeSingle();
      if (recipeError) {
        console.error("Could not check recipe copyright ownership", recipeError);
        return NextResponse.json(
          { error: "Could not verify who owns this recipe's copyright status." },
          { status: 500 }
        );
      }
      if (!recipe) {
        return NextResponse.json({ error: "Recipe not found." }, { status: 404 });
      }
      if (recipe.source_recipe_id) {
        return NextResponse.json(
          { error: "A copied recipe inherits the copyright status of its source." },
          { status: 403 }
        );
      }
    }

    // Body kan inneholde alle eller noen av disse:
    // name, ingredients, method, notes, og, fg, abv, volume, batch_id, is_public
    const updateData: any = {};

    for (const key of [
      "name",
      "ingredients",
      "method",
      "notes",
      "og",
      "fg",
      "abv",
      "volume",
      "batch_id",
      "is_public",
      "copyright_free",
    ]) {
      if (body[key] !== undefined) {
        updateData[key] = body[key];
      }
    }

    const [ownerColumn, ownerId] = recipeOwnerFilter(user.id);
    const { data, error } = await supabase
      .from("recipes")
      .update(updateData)
      .eq("id", recipeId)
      .eq(ownerColumn, ownerId)
      .select()
      .single();

    if (error) {
      console.error("UPDATE recipe error:", error);
      if (
        updateData.copyright_free !== undefined &&
        ["42703", "PGRST204"].includes(error.code ?? "")
      ) {
        return NextResponse.json(
          {
            error:
              "Apply the recipe copyright migration before changing this setting.",
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { error: "Kunne ikke oppdatere oppskriften", details: error.message },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Oppskrift ikke funnet" },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, updated: data });
  } catch (err: any) {
    console.error("RECIPES UPDATE ERROR:", err);
    return NextResponse.json(
      { error: "Serverfeil", details: err.message },
      { status: 500 }
    );
  }
}
