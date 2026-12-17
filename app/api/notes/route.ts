import { NextRequest, NextResponse } from "next/server";
import { parseMessageMentions } from "@/lib/community/mentions";
import { getNoteReferenceIds } from "@/lib/notes/references";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getSignedInUser() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  return { user, serviceRole };
}

async function validateOwnedReferences(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string,
  content: string
) {
  const { recipeIds, batchIds } = getNoteReferenceIds(parseMessageMentions(content));
  const [recipesResult, batchesResult] = await Promise.all([
    recipeIds.length
      ? serviceRole.from("recipes").select("id").in("id", recipeIds).eq("user_id", userId)
      : Promise.resolve({ data: [], error: null }),
    batchIds.length
      ? serviceRole.from("batches").select("id").in("id", batchIds).eq("user_id", userId)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (recipesResult.error || batchesResult.error) {
    console.error(
      "Could not validate note references",
      recipesResult.error || batchesResult.error
    );
    return { error: "Could not validate note references" as const };
  }
  if (
    recipesResult.data.length !== recipeIds.length ||
    batchesResult.data.length !== batchIds.length
  ) {
    return { error: "invalid" as const };
  }
  return { references: { recipeIds, batchIds } };
}

export async function GET(request: NextRequest) {
  const access = await getSignedInUser();
  if (!access) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const search = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (search.length > 100) {
    return NextResponse.json({ error: "Search text is too long" }, { status: 400 });
  }

  let query = access.serviceRole
    .from("user_notes")
    .select("id, title, content, is_favorite, is_pinned, created_at, updated_at")
    .eq("user_id", access.user.id)
    .order("is_pinned", { ascending: false })
    .order("is_favorite", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(100);
  if (search) {
    const pattern = `%${search.replace(/[%_\\,()]/g, "\\$&")}%`;
    query = query.or(`title.ilike.${pattern},content.ilike.${pattern}`);
  }
  const { data: notes, error } = await query;
  if (error) {
    console.error("Could not load user notes", error);
    return NextResponse.json({ error: "Could not load notes" }, { status: 500 });
  }
  return NextResponse.json({ notes: notes ?? [] }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: NextRequest) {
  const access = await getSignedInUser();
  if (!access) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  let body: { title?: unknown; content?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (
    typeof body.title !== "string" ||
    !body.title.trim() ||
    body.title.trim().length > 160 ||
    typeof body.content !== "string" ||
    body.content.length > 100_000
  ) {
    return NextResponse.json({ error: "Enter a title and note text under 100,000 characters" }, { status: 400 });
  }

  const references = await validateOwnedReferences(
    access.serviceRole,
    access.user.id,
    body.content
  );
  if ("error" in references) {
    if (references.error !== "invalid") {
      return NextResponse.json({ error: references.error }, { status: 500 });
    }
    return NextResponse.json({ error: "Notes can only reference your own recipes and batches" }, { status: 400 });
  }
  const { data: note, error } = await access.serviceRole
    .from("user_notes")
    .insert({
      user_id: access.user.id,
      title: body.title.trim(),
      content: body.content,
      referenced_recipes: references.references.recipeIds,
      referenced_batches: references.references.batchIds,
    })
    .select("id, title, content, is_favorite, is_pinned, created_at, updated_at")
    .single();
  if (error) {
    console.error("Could not create user note", error);
    return NextResponse.json({ error: "Could not create note" }, { status: 500 });
  }
  return NextResponse.json({ note }, { status: 201 });
}
