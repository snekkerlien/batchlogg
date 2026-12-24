import { NextResponse } from "next/server";
import { supabaseServer } from "../../../lib/supabase/supabaseServerFinal";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { recordBatchActivity } from "@/lib/brewing/batchActivity";
import { isBrewingTemperature, MANUAL_TEMPERATURE_SOURCE } from "@/lib/brewing/temperatures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    .select("id, batch_id, sg, temperature_c, source, created_at")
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

  let body: { batchId?: unknown; sg?: unknown; temperatureC?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const sg = body.sg ?? null;
  const temperatureC = body.temperatureC ?? null;
  if (temperatureC !== null && !isBrewingTemperature(temperatureC)) {
    return NextResponse.json({ error: "Enter a valid temperature" }, { status: 400 });
  }
  if (
    typeof body.batchId !== "string" ||
    body.batchId.length === 0 ||
    (sg === null && temperatureC === null) ||
    (sg !== null && (typeof sg !== "number" || !Number.isFinite(sg) || sg <= 0))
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

  if (sg === null) {
    const { error: temperatureError } = await serviceRole.from("batch_temperatures").insert({
      batch_id: batch.id,
      device_name: MANUAL_TEMPERATURE_SOURCE,
      temperature_c: temperatureC,
    });
    if (temperatureError) {
      console.error("Could not save the temperature", temperatureError);
      return NextResponse.json({ error: "Could not save the temperature" }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  }

  const { data, error } = await serviceRole
    .from("sg_readings")
    .insert({
      batch_id: batch.id,
      sg,
      ...(temperatureC === null ? {} : { temperature_c: temperatureC }),
    });

  if (error) {
    console.error("Failed to insert SG reading", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const activityRecorded = await recordBatchActivity(
    serviceRole,
    batch.id,
    user.id,
    "gravity_reading",
    Number(sg).toFixed(3)
  );
  return NextResponse.json({
    success: true,
    data,
    activityWarning: !activityRecorded,
  });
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
