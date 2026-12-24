import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { listActiveBatches } from "@/lib/connect/batches";
import { createRaptStreamToken, raptDeviceName } from "@/lib/connect/raptStream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// RAPT Data Stream setup in Batchlogg Connect.
async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

async function settingsResponse(serviceRole: SupabaseClient, userId: string) {
  const [stream, devices, batches] = await Promise.all([
    serviceRole
      .from("rapt_streams")
      .select("token, last_received_at, last_problem")
      .eq("user_id", userId)
      .maybeSingle(),
    serviceRole
      .from("rapt_devices")
      .select("id, external_id, name, batch_id, gravity, temperature_c, last_received_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    listActiveBatches(serviceRole, userId),
  ]);
  if (stream.error || devices.error || !batches) {
    console.error("Could not load RAPT settings", stream.error ?? devices.error);
    return NextResponse.json({ error: "Could not load RAPT settings" }, { status: 503 });
  }
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "https://batchlogg.com").replace(/\/+$/, "");
  return NextResponse.json({
    address: stream.data ? `${appUrl}/api/rapt/stream/${stream.data.token}` : null,
    lastReceivedAt: stream.data?.last_received_at ?? null,
    problem: stream.data?.last_problem ?? null,
    devices: (devices.data ?? []).map((device) => ({
      id: device.id,
      name: raptDeviceName(device.name, device.external_id),
      batchName: batches.find((batch) => batch.id === device.batch_id)?.name ?? null,
      gravity: device.gravity === null ? null : Number(device.gravity),
      temperatureC: device.temperature_c === null ? null : Number(device.temperature_c),
      lastReceivedAt: device.last_received_at,
    })),
  });
}

export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  return settingsResponse(serviceRole, result.auth.userId);
}

// Creates the address, or replaces it so the old one stops working.
export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId } = result.auth;
  const { replace } = await readBody(request);

  const { error } = await serviceRole
    .from("rapt_streams")
    .upsert(
      { user_id: userId, token: createRaptStreamToken(), last_received_at: null, last_problem: null },
      { onConflict: "user_id", ignoreDuplicates: replace !== true }
    );
  if (error) {
    console.error("Could not save the RAPT stream address", error);
    return NextResponse.json({ error: "Could not save the RAPT address" }, { status: 503 });
  }
  return settingsResponse(serviceRole, userId);
}

// Turns RAPT off: the address stops working and its devices are removed. Saved gravity readings stay.
export async function DELETE(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId } = result.auth;

  // The address goes first so no new message can add a device back.
  for (const table of ["rapt_streams", "rapt_devices"]) {
    const { error } = await serviceRole.from(table).delete().eq("user_id", userId);
    if (error) {
      console.error("Could not delete the RAPT setup", error);
      return NextResponse.json({ error: "Could not delete the RAPT address" }, { status: 503 });
    }
  }
  return settingsResponse(serviceRole, userId);
}
