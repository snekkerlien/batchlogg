import type { Metadata } from "next";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITE_URL = "https://batchlogg.com";

const hiddenMetadata: Metadata = {
  title: "Public recipe",
  robots: { index: false, follow: true },
};

export async function getPublicRecipeMetadata(
  recipeId: string,
  expectedUsername?: string
): Promise<Metadata> {
  if (!UUID_PATTERN.test(recipeId)) return hiddenMetadata;

  const { serviceRole } = supabaseServer();
  const { data: recipe, error: recipeError } = await serviceRole
    .from("recipes")
    .select("id, user_id, name, type")
    .eq("id", recipeId)
    .eq("is_public", true)
    .maybeSingle();
  if (recipeError) throw new Error(`Could not load recipe metadata: ${recipeError.message}`);
  if (!recipe) return hiddenMetadata;

  const { data: profile, error: profileError } = await serviceRole
    .from("profiles")
    .select("username")
    .eq("id", recipe.user_id)
    .eq("is_public", true)
    .maybeSingle();
  if (profileError) throw new Error(`Could not load recipe author metadata: ${profileError.message}`);
  if (!profile || (expectedUsername && profile.username !== expectedUsername)) {
    return hiddenMetadata;
  }

  const name = typeof recipe.name === "string" && recipe.name.trim()
    ? recipe.name.trim()
    : "Untitled recipe";
  const title = `${name} by ${profile.username}`;
  const category = typeof recipe.type === "string" && recipe.type.trim()
    ? recipe.type.trim().toLowerCase()
    : "brewing";
  const description =
    `Explore ${name}, a publicly shared ${category} recipe by ${profile.username} on Batchlogg.`
      .slice(0, 160);
  const canonical = `/members/${encodeURIComponent(profile.username)}/recipes/${encodeURIComponent(recipe.id)}`;
  const url = new URL(canonical, SITE_URL).toString();

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "article",
      siteName: "Batchlogg",
      url,
      title,
      description,
    },
    twitter: { card: "summary", title, description },
  };
}
