import type { SupabaseClient } from "@supabase/supabase-js";

export const ACTIVE_BATCH_STATUSES = ["Aktiv", "Sekundær", "secondary", "Conditioning"];

export interface ActiveBatch {
  id: string;
  name: string;
  vesselNumber: number | null;
  shared: boolean;
}

// Active batches in the user's own vessels and in vessels shared with them. Null when they could not be loaded.
export async function listActiveBatches(
  serviceRole: SupabaseClient,
  userId: string
): Promise<ActiveBatch[] | null> {
  const [ownedResult, sharedResult] = await Promise.all([
    serviceRole.from("kar").select("id, nummer").eq("user_id", userId),
    serviceRole.from("kar_contributors").select("kar_id").eq("user_id", userId),
  ]);
  if (ownedResult.error || sharedResult.error) {
    console.error("Could not load Connect vessels", ownedResult.error ?? sharedResult.error);
    return null;
  }

  const sharedIds = (sharedResult.data ?? []).map((share) => share.kar_id as string);
  const { data: sharedVessels, error: sharedVesselError } = sharedIds.length
    ? await serviceRole.from("kar").select("id, nummer").in("id", sharedIds)
    : { data: [], error: null };
  if (sharedVesselError) {
    console.error("Could not load shared Connect vessels", sharedVesselError);
    return null;
  }

  const vessels = new Map<string, { number: number | null; shared: boolean }>();
  for (const vessel of ownedResult.data ?? []) {
    vessels.set(vessel.id, { number: vessel.nummer ?? null, shared: false });
  }
  for (const vessel of sharedVessels ?? []) {
    if (!vessels.has(vessel.id)) vessels.set(vessel.id, { number: vessel.nummer ?? null, shared: true });
  }
  if (vessels.size === 0) return [];

  const { data: batches, error } = await serviceRole
    .from("batches")
    .select("id, name, status, aktivt_kar, startdato")
    .in("aktivt_kar", [...vessels.keys()])
    .in("status", ACTIVE_BATCH_STATUSES)
    .order("startdato", { ascending: false })
    .limit(200);
  if (error) {
    console.error("Could not load Connect batches", error);
    return null;
  }

  return (batches ?? []).map((batch) => {
    const vessel = vessels.get(batch.aktivt_kar);
    return {
      id: batch.id,
      name: batch.name || "Untitled batch",
      vesselNumber: vessel?.number ?? null,
      shared: vessel?.shared ?? false,
    };
  });
}
