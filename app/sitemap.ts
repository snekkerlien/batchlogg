import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import {
  getPublicRecipeSitemapEntries,
  PUBLIC_SITE_URL,
  staticSitemapEntries,
} from "../lib/seo/publicRecipeSitemap";

export const runtime = "nodejs";
export const revalidate = 3600;

export { staticSitemapEntries };

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase service configuration is required to generate the sitemap.");
  }
  const serviceRole = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const publicRecipes = await getPublicRecipeSitemapEntries(serviceRole, PUBLIC_SITE_URL);
  return [...staticSitemapEntries(), ...publicRecipes];
}
