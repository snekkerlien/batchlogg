import type { SupabaseClient } from "@supabase/supabase-js";
import { isAvailableSiteLanguage, type SiteLanguage } from "@/lib/i18n/language";
import { LABEL_DESIGN_BUCKET } from "@/lib/labels/labelDesigns";
import { fillPercent, LOW_KEG_PERCENT } from "@/lib/taproom/containers";
import { TAP_LIST_TOKEN_PATTERN } from "@/lib/taproom/pours";
import { isTaproomAvailableTo } from "@/lib/taproom/server";

export const LABEL_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type TapListBeer = {
  id: string;
  tap: number | null;
  name: string;
  style: string | null;
  abv: number | null;
  ebc: number | null;
  percent: number;
  low: boolean;
  glasses: number;
  labelUrl: string | null;
};

export type TapList = {
  name: string | null;
  language: SiteLanguage;
  guestsCanPour: boolean;
  glassSize: number;
  beers: TapListBeer[];
};

export type TapListOwner = {
  userId: string;
  name: string | null;
  guestsCanPour: boolean;
  glassSize: number;
};

/** Signed links to the label images of these batches, by batch. */
export async function loadLabelUrls(serviceRole: SupabaseClient, batchIds: string[]) {
  const urls: Record<string, string> = {};
  if (batchIds.length === 0) return urls;
  const { data: labels, error } = await serviceRole
    .from("batch_label_designs")
    .select("batch_id, object_path, content_type")
    .in("batch_id", batchIds);
  if (error) {
    console.error("Could not load keg label designs", error);
    return urls;
  }
  await Promise.all(
    (labels ?? [])
      .filter((label) => LABEL_IMAGE_TYPES.has(label.content_type))
      .map(async (label) => {
        const { data } = await serviceRole.storage
          .from(LABEL_DESIGN_BUCKET)
          .createSignedUrl(label.object_path, 3600);
        if (data?.signedUrl) urls[label.batch_id] = data.signedUrl;
      })
  );
  return urls;
}

/** A signed link to the label image of a recipe, or null when there is none to show. */
export async function loadRecipeLabelUrl(serviceRole: SupabaseClient, recipeId: string, ownerId: string) {
  const { data: label, error } = await serviceRole
    .from("recipe_label_designs")
    .select("object_path, content_type")
    .eq("recipe_id", recipeId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) console.error("Could not load the recipe label design", error);
  if (!label || !LABEL_IMAGE_TYPES.has(label.content_type)) return null;
  const { data } = await serviceRole.storage
    .from(LABEL_DESIGN_BUCKET)
    .createSignedUrl(label.object_path, 3600);
  return data?.signedUrl ?? null;
}

/** The owner of a shared tap list, or null when the link is wrong or sharing is off. */
export async function findTapListOwner(
  serviceRole: SupabaseClient,
  token: string
): Promise<TapListOwner | null> {
  if (!TAP_LIST_TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await serviceRole
    .from("taproom_settings")
    .select("user_id, tap_list_name, guests_can_pour, glass_size_l")
    .eq("tap_list_token", token)
    .eq("tap_list_enabled", true)
    .maybeSingle();
  if (error) throw error;
  if (!data || !(await isTaproomAvailableTo(serviceRole, data.user_id))) return null;
  return {
    userId: data.user_id,
    name: data.tap_list_name,
    guestsCanPour: data.guests_can_pour,
    glassSize: Number(data.glass_size_l),
  };
}

/** Only what guests should see: no weights, dates, notes or other kegs. */
export async function loadTapList(serviceRole: SupabaseClient, token: string): Promise<TapList | null> {
  const owner = await findTapListOwner(serviceRole, token);
  if (!owner) return null;
  const [kegsResult, profileResult] = await Promise.all([
    serviceRole
      .from("taproom_containers")
      .select("id, name, capacity, remaining, batch_id, beer_name, abv, tap_number")
      .eq("user_id", owner.userId)
      .eq("kind", "keg")
      .eq("status", "on_tap")
      .order("tap_number", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
    serviceRole.from("profiles").select("preferred_language").eq("id", owner.userId).maybeSingle(),
  ]);
  if (kegsResult.error) throw kegsResult.error;
  if (profileResult.error) console.error("Could not load the tap list language", profileResult.error);

  const kegs = kegsResult.data ?? [];
  const batchIds = [...new Set(kegs.flatMap((keg) => (keg.batch_id ? [keg.batch_id as string] : [])))];
  const [batchesResult, labelUrls] = await Promise.all([
    batchIds.length
      ? serviceRole
          .from("batches")
          .select("id, name, abv, ebc, beer_style")
          .eq("user_id", owner.userId)
          .in("id", batchIds)
      : { data: [], error: null },
    loadLabelUrls(serviceRole, batchIds),
  ]);
  if (batchesResult.error) throw batchesResult.error;
  const batches = new Map((batchesResult.data ?? []).map((batch) => [batch.id as string, batch]));

  const language = profileResult.data?.preferred_language;
  return {
    name: owner.name,
    language: isAvailableSiteLanguage(language) ? language : "en",
    guestsCanPour: owner.guestsCanPour,
    glassSize: owner.glassSize,
    beers: kegs.map((keg) => {
      const batch = batches.get(keg.batch_id);
      const abv = keg.abv ?? batch?.abv ?? null;
      const percent = fillPercent(Number(keg.remaining), Number(keg.capacity));
      return {
        id: keg.id,
        tap: keg.tap_number,
        name: keg.beer_name?.trim() || batch?.name?.trim() || keg.name,
        style: batch?.beer_style ?? null,
        abv: abv === null ? null : Math.round(Number(abv) * 10) / 10,
        ebc: batch?.ebc == null ? null : Number(batch.ebc),
        percent,
        low: percent < LOW_KEG_PERCENT,
        glasses: Math.floor(Number(keg.remaining) / owner.glassSize + 0.001),
        labelUrl: (keg.batch_id && labelUrls[keg.batch_id]) || null,
      };
    }),
  };
}
