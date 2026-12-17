import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { parseRaptAssignment } from "@/lib/connect/rapt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIVE_BATCH_STATUSES = ["Aktiv", "Sekundær", "secondary", "Conditioning"];

export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  const { data, error } = await serviceRole
    .from("rapt_temperature_assignments")
    .select("controller_id, batch_id, controller_name, serial_number")
    .eq("user_id", result.auth.userId)
    .order("controller_name", { ascending: true });
  if (error) {
    console.error("Could not load RAPT controller assignments", error);
    return NextResponse.json({ error: "Could not load RAPT assignments" }, { status: 503 });
  }

  return NextResponse.json({
    assignments: (data ?? []).map((assignment) => ({
      controllerId: assignment.controller_id,
      batchId: assignment.batch_id,
      controllerName: assignment.controller_name,
      serialNumber: assignment.serial_number,
    })),
  });
}

export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = parseRaptAssignment(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { userId } = result.auth;
  const { controller, batchId } = parsed;

  const { data: existing, error: existingError } = await serviceRole
    .from("rapt_temperature_assignments")
    .select("user_id")
    .eq("controller_id", controller.id)
    .maybeSingle();
  if (existingError) {
    console.error("Could not check the RAPT controller assignment", existingError);
    return NextResponse.json({ error: "Could not save RAPT assignment" }, { status: 503 });
  }
  if (existing && existing.user_id !== userId) {
    return NextResponse.json(
      { error: "This RAPT controller is assigned to another Batchlogg account." },
      { status: 409 }
    );
  }

  if (batchId === null) {
    const { error } = await serviceRole
      .from("rapt_temperature_assignments")
      .delete()
      .eq("controller_id", controller.id)
      .eq("user_id", userId);
    if (error) {
      console.error("Could not remove the RAPT controller assignment", error);
      return NextResponse.json({ error: "Could not save RAPT assignment" }, { status: 503 });
    }
    return NextResponse.json({ success: true });
  }

  const access = await getAccessibleBatches(serviceRole, userId, [batchId]);
  if ("error" in access) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status === 500 ? 503 : 404 }
    );
  }
  const { data: batch, error: batchError } = await serviceRole
    .from("batches")
    .select("status")
    .eq("id", batchId)
    .maybeSingle();
  if (batchError) {
    console.error("Could not verify the RAPT assignment batch", batchError);
    return NextResponse.json({ error: "Could not verify the batch" }, { status: 503 });
  }
  if (!batch || !ACTIVE_BATCH_STATUSES.includes(batch.status)) {
    return NextResponse.json({ error: "Choose an active batch." }, { status: 400 });
  }

  const values = {
    controller_id: controller.id,
    user_id: userId,
    batch_id: batchId,
    controller_name: controller.name,
    serial_number: controller.serialNumber,
    connection_state: controller.connectionState,
    temperature: controller.temperature,
    target_temperature: controller.targetTemperature,
    temperature_unit: controller.tempUnit,
    last_activity_at: controller.lastActivityTime,
    last_received_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (existing) {
    const { error } = await serviceRole
      .from("rapt_temperature_assignments")
      .update(values)
      .eq("controller_id", controller.id)
      .eq("user_id", userId);
    if (error) {
      console.error("Could not update the RAPT controller assignment", error);
      return NextResponse.json({ error: "Could not save RAPT assignment" }, { status: 503 });
    }
  } else {
    const { error } = await serviceRole
      .from("rapt_temperature_assignments")
      .insert(values);
    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "This RAPT controller is assigned to another Batchlogg account." },
          { status: 409 }
        );
      }
      console.error("Could not create the RAPT controller assignment", error);
      return NextResponse.json({ error: "Could not save RAPT assignment" }, { status: 503 });
    }
  }

  return NextResponse.json({ success: true });
}
