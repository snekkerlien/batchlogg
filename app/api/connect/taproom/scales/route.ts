import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import {
  applyScaleLevel,
  WEIGHED_CONTAINER_COLUMNS,
  type WeighedContainer,
} from "@/lib/taproom/scaleLevels";
import { parseScaleReports, parseScaleUpload, type ScaleReport } from "@/lib/taproom/scales";
import { isTaproomAvailableTo } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function retryLater(message?: string, error?: unknown) {
  if (message) console.error(message, error);
  return NextResponse.json({ error: "Could not save scale readings" }, { status: 503 });
}

async function loadContainers(serviceRole: SupabaseClient, userId: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, WeighedContainer>();
  const { data, error } = await serviceRole
    .from("taproom_containers")
    .select(WEIGHED_CONTAINER_COLUMNS)
    .eq("user_id", userId)
    .in("id", ids);
  if (error) {
    console.error("Could not load Taproom containers for scale readings", error);
    return null;
  }
  return new Map(((data ?? []) as WeighedContainer[]).map((container) => [container.id, container]));
}

// Saves the weight of every scale, and the level of the containers the user has put on them.
async function saveReports(serviceRole: SupabaseClient, userId: string, reports: ScaleReport[]) {
  const { data: saved, error } = await serviceRole
    .from("taproom_scales")
    .upsert(
      reports.map((report) => ({
        user_id: userId,
        external_id: report.externalId,
        name: report.name,
        weight_kg: report.grossWeightKg,
        remaining_l: report.remainingL,
        battery_v: report.batteryV,
        last_seen_at: report.recordedAt,
      })),
      { onConflict: "user_id,external_id" }
    )
    .select("id, external_id, container_id, container_set_at");
  if (error || !saved) return retryLater("Could not save keg scales", error);

  const reportById = new Map(reports.map((report) => [report.externalId, report]));
  let copied = false;
  for (const scale of saved) {
    const initial = reportById.get(scale.external_id)?.initialContainerId;
    if (!initial || scale.container_set_at !== null) continue;
    const { error: copyError } = await serviceRole.rpc("set_taproom_scale", {
      p_user_id: userId,
      p_container_id: initial,
      p_scale_id: scale.id,
      p_initial: true,
    });
    if (copyError) return retryLater("Could not copy a keg scale choice", copyError);
    copied = true;
  }

  let scales = saved;
  if (copied) {
    const reloaded = await serviceRole
      .from("taproom_scales")
      .select("id, external_id, container_id, container_set_at")
      .in("id", saved.map((scale) => scale.id));
    if (reloaded.error) return retryLater("Could not load keg scales", reloaded.error);
    scales = reloaded.data ?? [];
  }

  const containers = await loadContainers(
    serviceRole,
    userId,
    scales.flatMap((scale) => (scale.container_id ? [scale.container_id as string] : []))
  );
  if (!containers) return retryLater();
  for (const scale of scales) {
    const container = containers.get(scale.container_id);
    const report = reportById.get(scale.external_id);
    if (!container || !report) continue;
    const result = await applyScaleLevel(
      serviceRole,
      userId,
      container,
      { weightKg: report.grossWeightKg, remainingL: report.remainingL },
      report.recordedAt
    );
    if (result === "failed") return retryLater();
  }
  return NextResponse.json({ accepted: reports.map((report) => report.externalId) });
}

// { scales } holds the latest weight of every scale; the container is chosen in the Taproom.
// { readings } comes from Connect 0.1.4 and older, where the container is chosen on the PC. Rejected
// containers will never succeed, so those versions stop sending weights for them.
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
  const parsed =
    typeof body === "object" && body !== null && "scales" in body
      ? parseScaleReports(body)
      : parseScaleUpload(body);
  if ("error" in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  let available: boolean;
  try {
    available = await isTaproomAvailableTo(serviceRole, userId);
  } catch (error) {
    return retryLater("Could not check Taproom access for Connect", error);
  }
  if ("reports" in parsed) {
    return available ? saveReports(serviceRole, userId, parsed.reports) : NextResponse.json({ accepted: [] });
  }
  if (!available) {
    return NextResponse.json({
      accepted: [],
      rejected: parsed.readings.map((reading) => ({
        containerId: reading.containerId,
        reason: "container_not_found",
      })),
    });
  }

  const containers = await loadContainers(
    serviceRole,
    userId,
    parsed.readings.map((reading) => reading.containerId)
  );
  if (!containers) return retryLater();

  const accepted: string[] = [];
  const rejected: { containerId: string; reason: string }[] = [];
  for (const reading of parsed.readings) {
    const container = containers.get(reading.containerId);
    if (!container) {
      rejected.push({ containerId: reading.containerId, reason: "container_not_found" });
      continue;
    }
    const outcome = await applyScaleLevel(
      serviceRole,
      userId,
      container,
      { weightKg: reading.grossWeightKg, remainingL: null },
      reading.recordedAt
    );
    if (outcome === "failed") return retryLater();
    if (outcome === "missing_tare") rejected.push({ containerId: reading.containerId, reason: outcome });
    else accepted.push(reading.containerId);
  }
  return NextResponse.json({ accepted, rejected });
}
