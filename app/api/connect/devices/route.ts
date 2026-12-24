import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { loadUserDevices } from "@/lib/connect/devices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tells Connect which batch each of its devices is connected to. The batch is chosen in Batchlogg.
export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId, sessionId } = result.auth;

  // Only versions that leave the batch to Batchlogg ask for this.
  const { error } = await serviceRole
    .from("connect_devices")
    .update({ managed_by_computer: false })
    .eq("user_id", userId)
    .eq("last_session_id", sessionId)
    .eq("managed_by_computer", true);
  if (error) console.error("Could not update Connect devices after an update", error);

  const loaded = await loadUserDevices(serviceRole, userId);
  if (!loaded) return NextResponse.json({ error: "Could not load devices" }, { status: 503 });
  return NextResponse.json({
    devices: loaded.devices
      .filter((device) => device.source === "connect" && device.batchId)
      .map((device) => ({
        externalId: device.externalId,
        batchId: device.batchId,
        batchName: device.batchName,
      })),
  });
}
