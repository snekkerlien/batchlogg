import { NextResponse } from "next/server";
import { supabaseServer } from "../../../lib/supabase/supabaseServerFinal";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { canAccessBatch } from "@/lib/brewing/batchAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getAccessibleBatches(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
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

export async function GET(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const canViewGraph = await hasPremiumAccess(serviceRole, user.id);

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId");
  const { data: ownedBatches, error: batchesError } = batchId
    ? { data: [{ id: batchId }], error: null }
    : await serviceRole
        .from("batches")
        .select("id")
        .eq("user_id", user.id)
        .limit(5000);
  if (batchesError) {
    console.error("Could not load batches for SG history", batchesError);
    return NextResponse.json({ error: "Could not load SG history" }, { status: 500 });
  }

  const batchIds = [...new Set((ownedBatches ?? []).map((batch) => batch.id))];
  if (batchIds.length === 0) return NextResponse.json({ readings: [], canViewGraph });
  const access = await getAccessibleBatches(serviceRole, user.id, batchIds);
  if ("error" in access) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status }
    );
  }

  const { data, error } = await serviceRole
    .from("sg_readings")
    .select("id, batch_id, sg, created_at")
    .in("batch_id", batchIds)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    console.error("Could not load SG readings", error);
    return NextResponse.json({ error: "Could not load SG readings" }, { status: 500 });
  }
  return NextResponse.json({ readings: data ?? [], canViewGraph });
}

export async function POST(req: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: { batchId?: unknown; sg?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (
    typeof body.batchId !== "string" ||
    body.batchId.length === 0 ||
    typeof body.sg !== "number" ||
    !Number.isFinite(body.sg) ||
    body.sg <= 0
  ) {
    return NextResponse.json(
      { error: "A valid batchId and positive SG value are required" },
      { status: 400 }
    );
  }

  const { data: batch, error: batchError } = await serviceRole
    .from("batches")
    .select("id, user_id, aktivt_kar")
    .eq("id", body.batchId)
    .maybeSingle();

  if (batchError) {
    return NextResponse.json({ error: batchError.message }, { status: 500 });
  }

  if (!batch) {
    return NextResponse.json({ error: "Batch not found" }, { status: 404 });
  }

  const access = await getAccessibleBatches(serviceRole, user.id, [batch.id]);
  if ("error" in access) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status }
    );
  }

  const { data, error } = await serviceRole
    .from("sg_readings")
    .insert({ batch_id: batch.id, sg: body.sg });

  if (error) {
    console.error("Failed to insert SG reading", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, data });
}

export async function DELETE(req: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { id, batchId } = body as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !UUID_PATTERN.test(id) ||
    typeof batchId !== "string" ||
    !UUID_PATTERN.test(batchId)
  ) {
    return NextResponse.json(
      { error: "A valid reading ID and batch ID are required" },
      { status: 400 }
    );
  }

  const access = await getAccessibleBatches(serviceRole, user.id, [batchId]);
  if ("error" in access) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const { data, error } = await serviceRole
    .from("sg_readings")
    .delete()
    .eq("id", id)
    .eq("batch_id", batchId)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not delete SG reading", error);
    return NextResponse.json(
      { error: "Could not delete SG reading" },
      { status: 500 }
    );
  }
  if (!data) {
    return NextResponse.json({ error: "SG reading not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
