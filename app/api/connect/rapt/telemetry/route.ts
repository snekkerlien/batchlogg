import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { parseRaptTelemetryUpload } from "@/lib/connect/rapt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const parsed = parseRaptTelemetryUpload(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const accepted: string[] = [];
  const ignored: string[] = [];
  for (const controller of parsed.controllers) {
    const values = {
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
    let update = serviceRole
      .from("rapt_temperature_assignments")
      .update(values)
      .eq("controller_id", controller.id)
      .eq("user_id", result.auth.userId);
    update = controller.lastActivityTime
      ? update.or(`last_activity_at.is.null,last_activity_at.lte.${controller.lastActivityTime}`)
      : update.is("last_activity_at", null);

    const { data, error } = await update.select("controller_id");
    if (error) {
      console.error("Could not save RAPT temperature telemetry", error);
      return NextResponse.json({ error: "Could not save RAPT telemetry" }, { status: 503 });
    }
    if (data?.length) accepted.push(controller.id);
    else ignored.push(controller.id);
  }

  return NextResponse.json({ accepted, ignored });
}
