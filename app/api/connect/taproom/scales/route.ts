import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { remainingFromScale } from "@/lib/taproom/containers";
import { parseScaleUpload } from "@/lib/taproom/scales";
import { isTaproomAvailableTo } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Sets taproom levels from keg scale weights. A weight older than the current level, such as one
// recorded before the user edited the level by hand, is accepted but does not change anything.
// Rejected containers will never succeed, so Connect should stop sending weights for them.
export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId } = result.auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = parseScaleUpload(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    if (!(await isTaproomAvailableTo(serviceRole, userId))) {
      return NextResponse.json({
        accepted: [],
        rejected: parsed.readings.map((reading) => ({
          containerId: reading.containerId,
          reason: "container_not_found",
        })),
      });
    }
  } catch (error) {
    console.error("Could not check Taproom access for Connect", error);
    return NextResponse.json({ error: "Could not save scale readings" }, { status: 503 });
  }

  const { data: containers, error } = await serviceRole
    .from("taproom_containers")
    .select("id, kind, capacity, tare_weight_kg")
    .eq("user_id", userId)
    .in(
      "id",
      parsed.readings.map((reading) => reading.containerId)
    );
  if (error) {
    console.error("Could not load Taproom containers for scale readings", error);
    return NextResponse.json({ error: "Could not save scale readings" }, { status: 503 });
  }
  const byId = new Map((containers ?? []).map((container) => [container.id as string, container]));

  const accepted: string[] = [];
  const rejected: { containerId: string; reason: string }[] = [];
  for (const reading of parsed.readings) {
    const container = byId.get(reading.containerId);
    if (!container) {
      rejected.push({ containerId: reading.containerId, reason: "container_not_found" });
      continue;
    }
    const remaining = remainingFromScale(
      {
        kind: container.kind,
        capacity: Number(container.capacity),
        tare_weight_kg: container.tare_weight_kg === null ? null : Number(container.tare_weight_kg),
      },
      reading.grossWeightKg
    );
    if (remaining === null) {
      rejected.push({ containerId: reading.containerId, reason: "missing_tare" });
      continue;
    }
    const { error: updateError } = await serviceRole
      .from("taproom_containers")
      .update({
        remaining,
        level_source: "scale",
        level_updated_at: reading.recordedAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", reading.containerId)
      .eq("user_id", userId)
      .lt("level_updated_at", reading.recordedAt);
    if (updateError) {
      console.error("Could not save a scale reading", updateError);
      return NextResponse.json({ error: "Could not save scale readings" }, { status: 503 });
    }
    accepted.push(reading.containerId);
  }

  return NextResponse.json({ accepted, rejected });
}
