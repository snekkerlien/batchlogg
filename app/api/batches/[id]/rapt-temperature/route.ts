import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { checkConnectAccess } from "@/lib/connect/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Connect versions up to 0.1.4 synced controllers themselves. Those rows stop updating once Connect is
// updated, so old ones are left out.
const CONNECT_SYNC_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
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

  const denied = await checkConnectAccess(serviceRole, user.id);
  if (denied) return denied;

  const access = await getAccessibleBatches(serviceRole, user.id, [params.id]);
  if ("error" in access) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status === 500 ? 503 : 404 }
    );
  }

  const [synced, streamed] = await Promise.all([
    serviceRole
      .from("rapt_temperature_assignments")
      .select(
        "controller_id, controller_name, serial_number, connection_state, temperature, target_temperature, temperature_unit, last_activity_at, last_received_at"
      )
      .eq("batch_id", params.id)
      .gte("last_received_at", new Date(Date.now() - CONNECT_SYNC_MAX_AGE_MS).toISOString())
      .order("controller_name", { ascending: true }),
    serviceRole
      .from("rapt_devices")
      .select("external_id")
      .eq("batch_id", params.id)
      .is("gravity", null),
  ]);
  const error = synced.error ?? streamed.error;
  if (error) {
    console.error("Could not load RAPT temperature data for the batch", error);
    return NextResponse.json({ error: "Could not load RAPT temperature data" }, { status: 503 });
  }

  // Controllers on RAPT Data Streams are listed with the connected devices instead.
  const streamedIds = new Set((streamed.data ?? []).map((device) => device.external_id));
  return NextResponse.json({
    controllers: [
      ...(synced.data ?? [])
        .filter((controller) => !streamedIds.has(controller.controller_id))
        .map((controller) => ({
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
    ],
  });
}
