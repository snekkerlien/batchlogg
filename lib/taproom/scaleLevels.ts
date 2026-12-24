import type { SupabaseClient } from "@supabase/supabase-js";
import { remainingFromScale, type ContainerKind } from "@/lib/taproom/containers";

export const WEIGHED_CONTAINER_COLUMNS = "id, name, kind, capacity, tare_weight_kg";
// An older weight may be from before the keg was put on the scale.
const RECENT_WEIGHT_MS = 10 * 60 * 1000;
// Scales that have been gone for longer are only listed when a container stands on them.
const LISTED_SCALE_MS = 30 * 24 * 60 * 60 * 1000;

export type WeighedContainer = {
  id: string;
  name: string;
  kind: ContainerKind;
  capacity: number | string;
  tare_weight_kg: number | string | null;
};

export type TaproomScale = {
  id: string;
  name: string;
  container_id: string | null;
  weight_kg: number;
  last_seen_at: string;
};

/**
 * Sets a container's level from a weight. A weight older than the current level, such as one recorded
 * before the user edited the level by hand, changes nothing.
 */
export async function applyScaleWeight(
  serviceRole: SupabaseClient,
  userId: string,
  container: WeighedContainer,
  grossWeightKg: number,
  recordedAt: string
): Promise<"saved" | "missing_tare" | "failed"> {
  const remaining = remainingFromScale(
    {
      kind: container.kind,
      capacity: Number(container.capacity),
      tare_weight_kg: container.tare_weight_kg === null ? null : Number(container.tare_weight_kg),
    },
    grossWeightKg
  );
  if (remaining === null) return "missing_tare";
  const { error } = await serviceRole
    .from("taproom_containers")
    .update({
      remaining,
      level_source: "scale",
      level_updated_at: recordedAt,
      updated_at: new Date().toISOString(),
    })
    .eq("id", container.id)
    .eq("user_id", userId)
    .lt("level_updated_at", recordedAt);
  if (error) {
    console.error("Could not save a scale reading", error);
    return "failed";
  }
  return "saved";
}

/** The user's keg scales, or null when they could not be loaded. */
export async function loadScales(serviceRole: SupabaseClient, userId: string): Promise<TaproomScale[] | null> {
  const { data, error } = await serviceRole
    .from("taproom_scales")
    .select("id, name, container_id, weight_kg, last_seen_at")
    .eq("user_id", userId)
    .order("last_seen_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("Could not load keg scales", error);
    return null;
  }
  const oldest = Date.now() - LISTED_SCALE_MS;
  return (data as TaproomScale[]).filter(
    (scale) => scale.container_id !== null || Date.parse(scale.last_seen_at) > oldest
  );
}

/**
 * Puts a container on a scale, or takes it off when scaleId is null, and uses the scale's weight right
 * away when it is recent.
 */
export async function setContainerScale(
  serviceRole: SupabaseClient,
  userId: string,
  container: WeighedContainer,
  scaleId: string | null
) {
  const { data: saved, error } = await serviceRole.rpc("set_taproom_scale", {
    p_user_id: userId,
    p_container_id: container.id,
    p_scale_id: scaleId,
  });
  if (error || !saved) {
    console.error("Could not choose a keg scale", error);
    return false;
  }
  if (scaleId === null) return true;
  const { data: scale, error: scaleError } = await serviceRole
    .from("taproom_scales")
    .select("weight_kg, last_seen_at")
    .eq("id", scaleId)
    .maybeSingle();
  if (scaleError) console.error("Could not load the latest scale weight", scaleError);
  if (scale && Date.now() - Date.parse(scale.last_seen_at) <= RECENT_WEIGHT_MS) {
    await applyScaleWeight(serviceRole, userId, container, Number(scale.weight_kg), scale.last_seen_at);
  }
  return true;
}
