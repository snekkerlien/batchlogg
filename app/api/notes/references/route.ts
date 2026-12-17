import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type");
  const search = request.nextUrl.searchParams.get("search")?.trim() ?? "";
  if ((type !== "recipe" && type !== "batch") || search.length > 100) {
    return NextResponse.json({ error: "Invalid note reference search" }, { status: 400 });
  }

  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const pattern = `%${search.replace(/[%_\\]/g, "\\$&")}%`;
  if (type === "recipe") {
    const { data: recipes, error } = await serviceRole
      .from("recipes")
      .select("id, name, type, ingredients")
      .eq("user_id", user.id)
      .ilike("name", pattern)
      .order("name", { ascending: true })
      .limit(8);
    if (error) {
      console.error("Could not search owned recipes for note references", error);
      return NextResponse.json({ error: "Could not search your recipes" }, { status: 500 });
    }
    return NextResponse.json({
      mentions: (recipes ?? []).map((recipe) => {
        const recipeType = recipe.type?.trim() || "Recipe";
        const ingredients = recipe.ingredients;
        const style =
          recipeType.toLowerCase() === "beer" &&
          ingredients &&
          typeof ingredients === "object" &&
          "beer_style" in ingredients &&
          typeof ingredients.beer_style === "string"
            ? ingredients.beer_style.trim()
            : "";
        return {
          type: "recipe",
          id: recipe.id,
          name: recipe.name || "Untitled recipe",
          context: style ? `${recipeType} · ${style}` : recipeType,
        };
      }),
    });
  }

  const { data: batches, error } = await serviceRole
    .from("batches")
    .select("id, name, type, status")
    .eq("user_id", user.id)
    .ilike("name", pattern)
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) {
    console.error("Could not search owned batches for note references", error);
    return NextResponse.json({ error: "Could not search your batches" }, { status: 500 });
  }
  return NextResponse.json({
    mentions: (batches ?? []).map((batch) => ({
      type: "batch",
      id: batch.id,
      name: batch.name || "Unnamed batch",
      context: [batch.type, batch.status].filter(Boolean).join(" · ") || "Batch",
    })),
  });
}
