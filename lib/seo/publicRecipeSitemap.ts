import type { MetadataRoute } from "next";
import type { SupabaseClient } from "@supabase/supabase-js";

type PublicProfile = { id: string; username: string };
type PublicRecipe = { id: string; user_id: string; created_at: string | null };
export const PUBLIC_SITE_URL = "https://batchlogg.com";

export function staticSitemapEntries(): MetadataRoute.Sitemap {
  return [
    { url: PUBLIC_SITE_URL, changeFrequency: "monthly", priority: 1 },
    { url: `${PUBLIC_SITE_URL}/about`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${PUBLIC_SITE_URL}/faq`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${PUBLIC_SITE_URL}/connect/guides`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${PUBLIC_SITE_URL}/contact`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${PUBLIC_SITE_URL}/recipes`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${PUBLIC_SITE_URL}/community/forum`, changeFrequency: "daily", priority: 0.7 },
    { url: `${PUBLIC_SITE_URL}/abv-tools`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${PUBLIC_SITE_URL}/download-app`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${PUBLIC_SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${PUBLIC_SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.3 },
  ];
}

export function buildPublicRecipeSitemapEntries(
  profiles: PublicProfile[],
  recipes: PublicRecipe[],
  siteUrl: string
): MetadataRoute.Sitemap {
  const usernames = new Map(profiles.map((profile) => [profile.id, profile.username]));
  return recipes.flatMap((recipe) => {
    const username = usernames.get(recipe.user_id);
    if (!username) return [];
    const entry: MetadataRoute.Sitemap[number] = {
      url: `${siteUrl}/members/${encodeURIComponent(username)}/recipes/${encodeURIComponent(recipe.id)}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    };
    if (recipe.created_at && Number.isFinite(Date.parse(recipe.created_at))) {
      entry.lastModified = recipe.created_at;
    }
    return [entry];
  });
}

export async function getPublicRecipeSitemapEntries(
  serviceRole: SupabaseClient,
  siteUrl: string
): Promise<MetadataRoute.Sitemap> {
  const profiles: PublicProfile[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await serviceRole
      .from("profiles")
      .select("id, username")
      .eq("is_public", true)
      .order("id")
      .range(offset, offset + 499);
    if (error) throw new Error(`Could not load public recipe sitemap authors: ${error.message}`);
    profiles.push(...((data ?? []) as PublicProfile[]));
    if (!data || data.length < 500) break;
  }

  const recipes: PublicRecipe[] = [];
  const profileIds = profiles.map((profile) => profile.id);
  for (let profileOffset = 0; profileOffset < profileIds.length; profileOffset += 100) {
    const group = profileIds.slice(profileOffset, profileOffset + 100);
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await serviceRole
        .from("recipes")
        .select("id, user_id, created_at")
        .eq("is_public", true)
        .in("user_id", group)
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 499);
      if (error) throw new Error(`Could not load public recipe sitemap entries: ${error.message}`);
      recipes.push(...((data ?? []) as PublicRecipe[]));
      if (!data || data.length < 500) break;
    }
  }

  return buildPublicRecipeSitemapEntries(profiles, recipes, siteUrl);
}
