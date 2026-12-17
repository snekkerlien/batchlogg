import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sharePath(token: string) {
  return `/shared-recipes/${token}`;
}

async function getOwnerRecipe(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  recipeId: string,
  userId: string
) {
  return serviceRole
    .from("recipes")
    .select("id, is_public")
    .eq("id", recipeId)
    .eq("user_id", userId)
    .maybeSingle();
}

async function getAuthenticatedUser() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return { user, serviceRole, error };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const { user, serviceRole, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid recipe identifier" }, { status: 400 });
  }

  const { data: recipe, error: recipeError } = await getOwnerRecipe(
    serviceRole,
    params.id,
    user.id
  );
  if (recipeError) {
    console.error("Could not verify recipe ownership for share link", recipeError);
    return NextResponse.json({ error: "Could not load share link" }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  }
  const { data: link, error: linkError } = await serviceRole
    .from("recipe_share_links")
    .select("token")
    .eq("recipe_id", recipe.id)
    .eq("owner_id", user.id)
    .is("revoked_at", null)
    .maybeSingle();
  if (linkError) {
    console.error("Could not load recipe share link", linkError);
    return NextResponse.json({ error: "Could not load share link" }, { status: 500 });
  }

  return NextResponse.json(
    { sharePath: link ? sharePath(link.token) : null },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const { user, serviceRole, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid recipe identifier" }, { status: 400 });
  }

  const { data: recipe, error: recipeError } = await getOwnerRecipe(
    serviceRole,
    params.id,
    user.id
  );
  if (recipeError) {
    console.error("Could not verify recipe ownership for share link", recipeError);
    return NextResponse.json({ error: "Could not create share link" }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  }
  if (recipe.is_public) {
    return NextResponse.json(
      { error: "Only private recipes can have a secret share link" },
      { status: 409 }
    );
  }

  const { data: existingLink, error: existingLinkError } = await serviceRole
    .from("recipe_share_links")
    .select("token")
    .eq("recipe_id", recipe.id)
    .eq("owner_id", user.id)
    .is("revoked_at", null)
    .maybeSingle();
  if (existingLinkError) {
    console.error("Could not check for an existing recipe share link", existingLinkError);
    return NextResponse.json({ error: "Could not create share link" }, { status: 500 });
  }
  if (existingLink) {
    return NextResponse.json({ sharePath: sharePath(existingLink.token) });
  }

  const token = randomBytes(32).toString("base64url");
  const { error: insertError } = await serviceRole
    .from("recipe_share_links")
    .insert({ recipe_id: recipe.id, owner_id: user.id, token });
  if (insertError?.code === "23505") {
    const { data: concurrentLink, error: concurrentLinkError } = await serviceRole
      .from("recipe_share_links")
      .select("token")
      .eq("recipe_id", recipe.id)
      .eq("owner_id", user.id)
      .is("revoked_at", null)
      .maybeSingle();
    if (!concurrentLinkError && concurrentLink) {
      return NextResponse.json({ sharePath: sharePath(concurrentLink.token) });
    }
    console.error("Could not reload concurrently created recipe share link", concurrentLinkError);
    return NextResponse.json({ error: "Could not create share link" }, { status: 500 });
  }
  if (insertError) {
    console.error("Could not create recipe share link", insertError);
    return NextResponse.json({ error: "Could not create share link" }, { status: 500 });
  }

  return NextResponse.json({ sharePath: sharePath(token) });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const { user, serviceRole, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid recipe identifier" }, { status: 400 });
  }

  const { data: recipe, error: recipeError } = await getOwnerRecipe(
    serviceRole,
    params.id,
    user.id
  );
  if (recipeError) {
    console.error("Could not verify recipe ownership for share link", recipeError);
    return NextResponse.json({ error: "Could not revoke share link" }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
  }

  const { error: revokeError } = await serviceRole
    .from("recipe_share_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("recipe_id", recipe.id)
    .eq("owner_id", user.id)
    .is("revoked_at", null);
  if (revokeError) {
    console.error("Could not revoke recipe share link", revokeError);
    return NextResponse.json({ error: "Could not revoke share link" }, { status: 500 });
  }

  return NextResponse.json({ revoked: true });
}
