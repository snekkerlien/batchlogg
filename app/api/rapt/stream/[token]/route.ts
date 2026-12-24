import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { checkConnectAccess } from "@/lib/connect/auth";
import { ACTIVE_BATCH_STATUSES } from "@/lib/connect/batches";
import {
  describeRaptPayload,
  isRaptStreamToken,
  MAX_RAPT_BODY_LENGTH,
  MAX_RAPT_DEVICES,
  parseRaptStream,
  raptDeviceName,
  raptReadingId,
  raptTemperatureId,
} from "@/lib/connect/raptStream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unavailable(message: string, error: unknown) {
  console.error(message, error);
  return NextResponse.json({ error: "Could not save the reading" }, { status: 503 });
}

// Receives RAPT Brew Data Streams. The token in the address is the only credential RAPT can send.
export async function POST(request: Request, { params }: { params: { token: string } }) {
  if (!isRaptStreamToken(params.token)) {
    return NextResponse.json({ error: "Unknown address" }, { status: 404 });
  }
  const { serviceRole } = supabaseServer();
  const { data: stream, error: streamError } = await serviceRole
    .from("rapt_streams")
    .select("user_id")
    .eq("token", params.token)
    .maybeSingle();
  if (streamError) return unavailable("Could not look up the RAPT stream", streamError);
  if (!stream) return NextResponse.json({ error: "Unknown address" }, { status: 404 });
  const userId = stream.user_id as string;

  const denied = await checkConnectAccess(serviceRole, userId);
  if (denied) return denied;

  const text = Number(request.headers.get("content-length") ?? 0) > MAX_RAPT_BODY_LENGTH
    ? null
    : await request.text();
  if (text === null || text.length > MAX_RAPT_BODY_LENGTH) {
    return NextResponse.json({ error: "The message is too large" }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }

  const receivedAt = new Date().toISOString();
  const recordStream = async (problem: string | null) => {
    const { error } = await serviceRole
      .from("rapt_streams")
      .update({ last_received_at: receivedAt, last_problem: problem })
      .eq("user_id", userId);
    if (error) console.error("Could not update the RAPT stream", error);
  };
  // Answered with 200 because sending the same message again would not help.
  const ignore = async (problem: string) => {
    await recordStream(problem);
    return NextResponse.json({ accepted: false });
  };

  const reading = parseRaptStream(body);
  if (!reading) return ignore(body === undefined ? "not JSON" : describeRaptPayload(body));

  const { data: known, error: knownError } = await serviceRole
    .from("rapt_devices")
    .select("external_id")
    .eq("user_id", userId)
    .limit(MAX_RAPT_DEVICES);
  if (knownError) return unavailable("Could not load RAPT devices", knownError);
  const isKnown = (known ?? []).some((device) => device.external_id === reading.deviceId);
  if (!isKnown && (known ?? []).length >= MAX_RAPT_DEVICES) return ignore("too many devices");

  const { data: device, error: deviceError } = await serviceRole
    .from("rapt_devices")
    .upsert(
      {
        user_id: userId,
        external_id: reading.deviceId,
        temperature_c: reading.temperatureC,
        target_temperature_c: reading.targetTemperatureC,
        last_received_at: receivedAt,
        ...(reading.name ? { name: reading.name } : {}),
        ...(reading.gravity === null ? {} : { gravity: reading.gravity }),
        ...(reading.battery === null ? {} : { battery: reading.battery }),
      },
      { onConflict: "user_id,external_id" }
    )
    .select("id, name, batch_id, gravity")
    .single();
  if (deviceError) return unavailable("Could not save the RAPT device", deviceError);

  // A hydrometer's temperature is saved with its gravity. Other devices have a temperature history.
  const isController = device.gravity === null;
  if (device.batch_id && (reading.gravity !== null || (isController && reading.temperatureC !== null))) {
    const access = await getAccessibleBatches(serviceRole, userId, [device.batch_id]);
    if ("error" in access && access.status === 500) {
      return unavailable("Could not verify the RAPT device batch", access.error);
    }
    if (!("error" in access)) {
      const { data: batch, error: batchError } = await serviceRole
        .from("batches")
        .select("status")
        .eq("id", device.batch_id)
        .maybeSingle();
      if (batchError) return unavailable("Could not verify the RAPT device batch", batchError);
      if (batch && ACTIVE_BATCH_STATUSES.includes(batch.status) && isController) {
        const { error: temperatureError } = await serviceRole.from("batch_temperatures").upsert(
          {
            id: raptTemperatureId(device.id, device.batch_id),
            batch_id: device.batch_id,
            device_name: raptDeviceName(device.name, reading.deviceId),
            temperature_c: reading.temperatureC,
            created_at: receivedAt,
          },
          { onConflict: "id", ignoreDuplicates: true }
        );
        if (temperatureError) return unavailable("Could not save the RAPT temperature", temperatureError);
      } else if (batch && ACTIVE_BATCH_STATUSES.includes(batch.status)) {
        const { error: readingError } = await serviceRole.from("sg_readings").upsert(
          {
            batch_id: device.batch_id,
            sg: reading.gravity,
            temperature_c: reading.temperatureC,
            source: "connect",
            client_reading_id: raptReadingId(device.id),
            created_at: receivedAt,
          },
          { onConflict: "client_reading_id", ignoreDuplicates: true }
        );
        if (readingError) return unavailable("Could not save the RAPT reading", readingError);
      }
    }
  }

  await recordStream(null);
  return NextResponse.json({ accepted: true });
}
