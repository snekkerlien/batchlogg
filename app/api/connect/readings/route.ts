import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { parseConnectUpload, type RejectedReading } from "@/lib/connect/readings";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Uploads are idempotent: readings already stored under the same ID count as accepted.
// Rejected readings will never succeed and should be dropped; a 5xx response means retry later.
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

  const rejected: RejectedReading[] = [...parsed.rejected];
  let readings = parsed.readings;
  const batchIds = [...new Set(readings.map((reading) => reading.batchId))];
  const deniedBatches = new Set<string>();
  for (const batchId of batchIds) {
    const access = await getAccessibleBatches(serviceRole, userId, [batchId]);
    if ("error" in access) {
      if (access.status === 500) {
        return NextResponse.json({ error: "Could not verify batch access" }, { status: 503 });
      }
      deniedBatches.add(batchId);
    }
  }
  readings = readings.filter((reading) => {
    if (!deniedBatches.has(reading.batchId)) return true;
    rejected.push({ id: reading.id, reason: "batch_not_found" });
    return false;
  });
  if (readings.length === 0) {
    return NextResponse.json({ accepted: [], rejected });
  }

  const devices = new Map<string, (typeof readings)[number]["device"] & { lastSeenAt: string }>();
  for (const reading of readings) {
    const known = devices.get(reading.device.externalId);
    if (!known || known.lastSeenAt < reading.recordedAt) {
      devices.set(reading.device.externalId, { ...reading.device, lastSeenAt: reading.recordedAt });
    }
  }
  const { data: savedDevices, error: deviceError } = await serviceRole
    .from("connect_devices")
    .upsert(
      [...devices.values()].map((device) => ({
        user_id: userId,
        external_id: device.externalId,
        kind: device.kind,
        transport: device.transport,
        name: device.name,
        last_session_id: sessionId,
        last_seen_at: device.lastSeenAt,
      })),
      { onConflict: "user_id,external_id" }
    )
    .select("id, external_id");
  if (deviceError) {
    console.error("Could not save Connect devices", deviceError);
    return NextResponse.json({ error: "Could not save readings" }, { status: 503 });
  }
  const deviceIds = new Map(
    (savedDevices ?? []).map((device) => [device.external_id as string, device.id as string])
  );

  const { error: insertError } = await serviceRole
    .from("sg_readings")
    .upsert(
      readings.map((reading) => ({
        batch_id: reading.batchId,
        sg: reading.sg,
        temperature_c: reading.temperatureC,
        source: "connect",
        connect_device_id: deviceIds.get(reading.device.externalId) ?? null,
        client_reading_id: reading.id,
        created_at: reading.recordedAt,
      })),
      { onConflict: "client_reading_id", ignoreDuplicates: true }
    );
  if (insertError) {
    console.error("Could not save Connect readings", insertError);
    return NextResponse.json({ error: "Could not save readings" }, { status: 503 });
  }

  return NextResponse.json({ accepted: readings.map((reading) => reading.id), rejected });
}
