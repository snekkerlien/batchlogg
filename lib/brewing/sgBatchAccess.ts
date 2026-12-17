import type { SupabaseClient } from "@supabase/supabase-js";
import { canAccessBatch } from "@/lib/brewing/batchAccess";

// Returns an error when any requested batch is missing or not accessible to the user.
export async function getAccessibleBatches(
  serviceRole: SupabaseClient,
  userId: string,
  requestedIds: string[]
) {
  if (requestedIds.length > 500) {
    return { error: "Too many batches requested", status: 400 as const };
  }

  const { data: batches, error } = await serviceRole
    .from("batches")
    .select("id, user_id, aktivt_kar")
    .in("id", requestedIds);
  if (error) {
    console.error("Could not load batches for SG access", error);
    return { error: "Could not load batches", status: 500 as const };
  }
  if ((batches ?? []).length !== requestedIds.length) {
    return { error: "One or more batches were not found", status: 404 as const };
  }

  const sharedVesselIds = [
    ...new Set(
      (batches ?? [])
        .filter((batch) => batch.user_id !== userId)
        .map((batch) => batch.aktivt_kar)
        .filter((id): id is string => typeof id === "string")
    ),
  ];
  const [vesselsResult, sharesResult] = await Promise.all([
    sharedVesselIds.length
      ? serviceRole
          .from("kar")
          .select("id, user_id")
          .in("id", sharedVesselIds)
      : Promise.resolve({ data: [], error: null }),
    sharedVesselIds.length
      ? serviceRole
          .from("kar_contributors")
          .select("kar_id")
          .eq("user_id", userId)
          .in("kar_id", sharedVesselIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (vesselsResult.error) {
    console.error("Could not verify vessel ownership for SG access", vesselsResult.error);
    return { error: "Could not verify batch access", status: 500 as const };
  }
  const vesselOwners = new Map(
    (vesselsResult.data ?? []).map((vessel) => [vessel.id, vessel.user_id])
  );
  const shares = sharesResult.data;
  const sharesError = sharesResult.error;
  if (sharesError) {
    console.error("Could not verify shared-vessel SG access", sharesError);
    return { error: "Could not verify batch access", status: 500 as const };
  }

  const sharedSet = new Set((shares ?? []).map((share) => share.kar_id));
  if (
    (batches ?? []).some(
      (batch) =>
        !canAccessBatch({
          batchOwnerId: batch.user_id,
          vesselOwnerId: batch.aktivt_kar
            ? vesselOwners.get(batch.aktivt_kar) ?? null
            : null,
          viewerId: userId,
          isVesselContributor: batch.aktivt_kar
            ? sharedSet.has(batch.aktivt_kar)
            : false,
        })
    )
  ) {
    return { error: "One or more batches were not found", status: 404 as const };
  }

  return { batches: batches ?? [] };
}
