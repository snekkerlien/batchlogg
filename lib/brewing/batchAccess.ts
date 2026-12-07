export function canAccessBatch({
  batchOwnerId,
  vesselOwnerId,
  viewerId,
  isVesselContributor,
}: {
  batchOwnerId: string;
  vesselOwnerId: string | null;
  viewerId: string;
  isVesselContributor: boolean;
}) {
  return (
    batchOwnerId === viewerId ||
    vesselOwnerId === viewerId ||
    isVesselContributor
  );
}
