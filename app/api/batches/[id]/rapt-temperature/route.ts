import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type RouteContext = { params: { id: string } };

export async function GET(request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid batch ID" }, { status: 400 });
  }
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const access = await getAccessibleBatches(serviceRole, user.id, [params.id]);
  if ("error" in access) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status === 500 ? 503 : 404 }
    );
  }

  const { data, error } = await serviceRole
    .from("rapt_temperature_assignments")
    .select(
      "controller_id, controller_name, serial_number, connection_state, temperature, target_temperature, temperature_unit, last_activity_at, last_received_at"
    )
    .eq("batch_id", params.id)
    .order("controller_name", { ascending: true });
  if (error) {
    console.error("Could not load RAPT temperature data for the batch", error);
    return NextResponse.json({ error: "Could not load RAPT temperature data" }, { status: 503 });
  }

  return NextResponse.json({
    controllers: (data ?? []).map((controller) => ({
      controllerId: controller.controller_id,
      name: controller.controller_name,
      serialNumber: controller.serial_number,
      connectionState: controller.connection_state,
      temperature: controller.temperature === null ? null : Number(controller.temperature),
      targetTemperature:
        controller.target_temperature === null ? null : Number(controller.target_temperature),
      temperatureUnit: controller.temperature_unit,
      lastActivityAt: controller.last_activity_at,
      lastReceivedAt: controller.last_received_at,
    })),
  });
}
