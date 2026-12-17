import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type");
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if ((type !== "recipe" && type !== "batch") || !UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Invalid referenced item" }, { status: 400 });
  }

  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const table = type === "recipe" ? "recipes" : "batches";
  const { data: item, error: itemError } = await serviceRole
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (itemError) {
    console.error("Could not verify note backlink target ownership", itemError);
    return NextResponse.json({ error: "Could not load note backlinks" }, { status: 500 });
  }
  if (!item) return NextResponse.json({ error: "Referenced item not found" }, { status: 404 });

  const column = type === "recipe" ? "referenced_recipes" : "referenced_batches";
  const { data: notes, error } = await serviceRole
    .from("user_notes")
    .select("id, title, updated_at")
    .eq("user_id", user.id)
    .contains(column, [id])
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("Could not load notes referring to item", error);
    return NextResponse.json({ error: "Could not load note backlinks" }, { status: 500 });
  }
  return NextResponse.json({ notes: notes ?? [] }, {
    headers: { "Cache-Control": "no-store" },
  });
}
