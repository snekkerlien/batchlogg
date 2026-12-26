import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { checkConnectAccess } from "@/lib/connect/auth";
import { ACTIVE_BATCH_STATUSES } from "@/lib/connect/batches";
import { loadOtherBatchDevices, loadUserDevices, saveLatestReading } from "@/lib/connect/devices";
import { isUuid } from "@/lib/connect/readings";
import { confirmUserCameras, signalConnect } from "@/lib/brewcam/signal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEVICE_TABLES = {
  connect: "connect_devices",
  rapt: "rapt_devices",
  camera: "brewcam_cameras",
};

async function authenticate() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }
  const denied = await checkConnectAccess(serviceRole, user.id);
  return denied ? { response: denied } : { serviceRole, userId: user.id };
}

// The user's brewing devices. With ?batchId, also those other brewers have connected to that batch.
export async function GET(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const userId = user.id;

  // Loaded during the access check to save time, but only sent when access is granted.
  const [denied, loaded] = await Promise.all([
    checkConnectAccess(serviceRole, userId),
    loadUserDevices(serviceRole, userId),
    confirmUserCameras(serviceRole, userId),
  ]);
  if (denied) return denied;
  const batchId = new URL(request.url).searchParams.get("batchId");
  const batch = loaded?.batches.find(({ id }) => id === batchId);
  const others = batch ? await loadOtherBatchDevices(serviceRole, userId, batch) : [];
  if (!loaded || !others) {
    return NextResponse.json({ error: "Could not load devices" }, { status: 503 });
  }
  return NextResponse.json({ ...loaded, others });
}

// { source, id, batchId } connects a device or camera to a batch, or disconnects it when batchId is null.
// { source: "connect", id, hidden } hides a device from the list of devices to connect, or shows it again.
export async function PATCH(request: Request) {
  const auth = await authenticate();
  if ("response" in auth) return auth.response;
  const { serviceRole, userId } = auth;

  const body: unknown = await request.json().catch(() => null);
  const input = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const { source, id, batchId, hidden } = input;
  const hides = typeof hidden === "boolean" && source === "connect";
  if (
    (source !== "connect" && source !== "rapt" && source !== "camera") ||
    !isUuid(id) ||
    (!hides && batchId !== null && !isUuid(batchId))
  ) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { data: device, error: deviceError } = await serviceRole
    .from(DEVICE_TABLES[source])
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (deviceError) {
    console.error("Could not load the device", deviceError);
    return NextResponse.json({ error: "Could not save the device" }, { status: 503 });
  }
  if (!device) return NextResponse.json({ error: "Device not found" }, { status: 404 });

  if (hides) {
    const { error } = await serviceRole.from("connect_devices").update({ hidden }).eq("id", id);
    if (error) {
      console.error("Could not hide or show the device", error);
      return NextResponse.json({ error: "Could not save the device" }, { status: 503 });
    }
    return NextResponse.json({ success: true });
  }

  if (device.managed_by_computer) {
    return NextResponse.json(
      { error: "Update Batchlogg Connect on the PC before you change the batch here." },
      { status: 409 }
    );
  }
  if (isUuid(batchId)) {
    const access = await getAccessibleBatches(serviceRole, userId, [batchId]);
    if ("error" in access) {
      return access.status === 500
        ? NextResponse.json({ error: "Could not save the device" }, { status: 503 })
        : NextResponse.json({ error: "Batch not found" }, { status: 404 });
    }
    const { data: batch, error } = await serviceRole
      .from("batches")
      .select("status")
      .eq("id", batchId)
      .maybeSingle();
    if (error) {
      console.error("Could not verify the device batch", error);
      return NextResponse.json({ error: "Could not save the device" }, { status: 503 });
    }
    if (!batch || !ACTIVE_BATCH_STATUSES.includes(batch.status)) {
      return NextResponse.json({ error: "Choose an active batch." }, { status: 409 });
    }
  }

  const { data: saved, error } =
    source === "connect"
      ? await serviceRole.rpc("set_connect_device_batch", {
          p_user_id: userId,
          p_device_id: id,
          p_batch_id: batchId,
        })
      : source === "camera"
        ? await serviceRole.rpc("set_brewcam_camera_batch", {
            p_user_id: userId,
            p_camera_id: id,
            p_batch_id: batchId,
          })
        : await serviceRole
          .from("rapt_devices")
          .update({ batch_id: batchId })
          .eq("id", id)
          .eq("user_id", userId)
          .select("id")
          .maybeSingle();
  if (error || !saved) {
    console.error("Could not connect the device to the batch", error);
    return NextResponse.json({ error: "Could not save the device" }, { status: 503 });
  }
  if (source === "camera") {
    // Connect shows the batch, and disconnects those who were watching.
    const { data: sessions, error: sessionsError } = await serviceRole
      .from("brewcam_sessions")
      .select("id")
      .eq("camera_id", id);
    if (sessionsError) console.error("Could not load the BrewCam session", sessionsError);
    await signalConnect((sessions ?? []).map((session) => session.id));
  }
  if (isUuid(batchId) && source !== "camera") {
    if (device.hidden) {
      await serviceRole.from("connect_devices").update({ hidden: false }).eq("id", id);
    }
    await saveLatestReading(serviceRole, source, id, batchId);
  }
  return NextResponse.json({ success: true });
}
