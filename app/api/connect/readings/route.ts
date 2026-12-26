import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { batchAt, type DeviceLink } from "@/lib/connect/deviceLinks";
import {
  parseConnectUpload,
  type ConnectReading,
  type RejectedReading,
} from "@/lib/connect/readings";
import { raptTemperatureId } from "@/lib/connect/raptStream";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function retryLater(message: string, error: unknown) {
  console.error(message, error);
  return NextResponse.json({ error: "Could not save readings" }, { status: 503 });
}

// Uploads are idempotent: readings already stored under the same ID count as accepted.
// Rejected readings will never succeed and should be dropped; a 5xx response means retry later.
// A reading from a device that is not connected to a batch only updates the device.
export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId, sessionId } = result.auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = parseConnectUpload(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const access = new Map<string, "allowed" | "denied" | "unknown">();
  const checkBatches = async (batchIds: (string | null)[]) => {
    for (const batchId of new Set(batchIds)) {
      if (batchId === null || access.has(batchId)) continue;
      const batch = await getAccessibleBatches(serviceRole, userId, [batchId]);
      access.set(batchId, !("error" in batch) ? "allowed" : batch.status === 500 ? "unknown" : "denied");
    }
    return ![...access.values()].includes("unknown");
  };
  const accessUnknown = () =>
    NextResponse.json({ error: "Could not verify batch access" }, { status: 503 });

  const rejected: RejectedReading[] = [...parsed.rejected];
  if (!(await checkBatches(parsed.readings.map((reading) => reading.batchId)))) return accessUnknown();
  const readings = parsed.readings.filter((reading) => {
    if (reading.batchId === null || access.get(reading.batchId) === "allowed") return true;
    rejected.push({ id: reading.id, reason: "batch_not_found" });
    return false;
  });
  if (readings.length === 0) {
    return NextResponse.json({ accepted: [], rejected });
  }

  const latestByDevice = new Map<string, ConnectReading>();
  for (const reading of readings) {
    const known = latestByDevice.get(reading.device.externalId);
    if (!known || known.recordedAt < reading.recordedAt) {
      latestByDevice.set(reading.device.externalId, reading);
    }
  }
  const { data: savedDevices, error: deviceError } = await serviceRole
    .from("connect_devices")
    .upsert(
      [...latestByDevice.values()].map((reading) => ({
        user_id: userId,
        external_id: reading.device.externalId,
        kind: reading.device.kind,
        transport: reading.device.transport,
        name: reading.device.name,
        last_session_id: sessionId,
        last_seen_at: reading.recordedAt,
        latest_reading_id: reading.id,
        latest_sg: reading.sg,
        latest_temperature_c: reading.temperatureC,
        target_temperature_c: reading.targetTemperatureC,
        battery_v: reading.batteryV,
        rssi: reading.rssi,
        managed_by_computer: reading.batchId !== null,
      })),
      { onConflict: "user_id,external_id" }
    )
    .select("id, external_id");
  if (deviceError) return retryLater("Could not save Connect devices", deviceError);
  const deviceIds = new Map(
    (savedDevices ?? []).map((device) => [device.external_id as string, device.id as string])
  );

  const { data: savedLinks, error: linksError } = await serviceRole
    .from("connect_device_links")
    .select("device_id, batch_id, started_at, ended_at")
    .in("device_id", [...deviceIds.values()])
    .order("started_at", { ascending: false })
    .limit(1000);
  if (linksError) return retryLater("Could not load Connect device links", linksError);
  const links = (savedLinks ?? []) as DeviceLink[];

  // Batches chosen on the PC are copied to Batchlogg. Older Connect versions keep deciding the batch,
  // while newer ones only pass on the batch that was chosen before they were updated.
  for (const [externalId, latest] of latestByDevice) {
    const deviceId = deviceIds.get(externalId);
    if (!deviceId) continue;
    const own = links.filter((link) => link.device_id === deviceId);
    const batchId = latest.batchId ?? (own.length === 0 ? latest.initialBatchId : null);
    if (!batchId || own.some((link) => link.batch_id === batchId && link.ended_at === null)) continue;
    if (!(await checkBatches([batchId]))) return accessUnknown();
    if (access.get(batchId) !== "allowed") continue;
    const startedAt = readings
      .filter(
        (reading) =>
          reading.device.externalId === externalId &&
          (reading.batchId ?? reading.initialBatchId) === batchId
      )
      .map((reading) => reading.recordedAt)
      .sort()[0];
    const { data: linked, error } = await serviceRole.rpc("set_connect_device_batch", {
      p_user_id: userId,
      p_device_id: deviceId,
      p_batch_id: batchId,
      p_started_at: startedAt,
    });
    if (error) return retryLater("Could not copy a Connect batch link", error);
    if (linked) links.push({ device_id: deviceId, batch_id: batchId, started_at: startedAt, ended_at: null });
  }

  const placed = readings.map((reading) => {
    const deviceId = deviceIds.get(reading.device.externalId) ?? null;
    return {
      reading,
      deviceId,
      batchId: reading.batchId ?? (deviceId ? batchAt(links, deviceId, reading.recordedAt) : null),
    };
  });
  if (!(await checkBatches(placed.map(({ batchId }) => batchId)))) return accessUnknown();
  const allowed = placed.filter(({ batchId }) => batchId !== null && access.get(batchId) === "allowed");
  const rows = allowed.flatMap(({ reading, deviceId, batchId }) =>
    reading.sg !== null
      ? [{
          batch_id: batchId,
          sg: reading.sg,
          temperature_c: reading.temperatureC,
          source: "connect",
          connect_device_id: deviceId,
          client_reading_id: reading.id,
          created_at: reading.recordedAt,
        }]
      : []
  );
  if (rows.length > 0) {
    const { error: insertError } = await serviceRole
      .from("sg_readings")
      .upsert(rows, { onConflict: "client_reading_id", ignoreDuplicates: true });
    if (insertError) return retryLater("Could not save Connect readings", insertError);
  }

  // Like for RAPT controllers, one temperature an hour is kept for each device.
  const temperatures = allowed.flatMap(({ reading, deviceId, batchId }) =>
    reading.sg === null && deviceId && batchId
      ? [{
          id: raptTemperatureId(deviceId, batchId, Date.parse(reading.recordedAt)),
          batch_id: batchId,
          device_name: reading.device.name,
          temperature_c: reading.temperatureC,
          created_at: reading.recordedAt,
        }]
      : []
  );
  if (temperatures.length > 0) {
    const { error: temperatureError } = await serviceRole
      .from("batch_temperatures")
      .upsert(temperatures, { onConflict: "id", ignoreDuplicates: true });
    if (temperatureError) return retryLater("Could not save Connect temperatures", temperatureError);
  }

  return NextResponse.json({ accepted: readings.map((reading) => reading.id), rejected });
}
