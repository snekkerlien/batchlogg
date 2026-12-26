import { NextResponse } from "next/server";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { listActiveBatches } from "@/lib/connect/batches";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { confirmUserCameras, POLLED_TTL_MS, signalAccess } from "@/lib/brewcam/signal";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CAMERAS_PER_CONNECT = 4;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readJson(request: Request): Promise<unknown | null> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 1024) return null;
  try {
    const text = await request.text();
    if (text.length > 1024) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Connect sends the batch only in version 0.1.4 and older. Newer versions share the camera with Batchlogg,
// where the user chooses the batch.
export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid session details" }, 400);
  }

  const values = body as Record<string, unknown>;
  const choosesBatch = "batchId" in values;
  const batchId = typeof values.batchId === "string" ? values.batchId : "";
  const cameraKey = typeof values.cameraKey === "string" ? values.cameraKey.toLowerCase() : "";
  const cameraName =
    typeof values.cameraName === "string"
      ? values.cameraName.trim().replace(/\s+/g, " ")
      : "";
  if (
    (choosesBatch && !UUID_PATTERN.test(batchId)) ||
    !UUID_PATTERN.test(cameraKey) ||
    !cameraName ||
    cameraName.length > 80
  ) {
    return json({ error: "Choose a batch and camera name" }, 400);
  }

  if (choosesBatch) {
    const access = await getAccessibleBatches(serviceRole, result.auth.userId, [batchId]);
    if ("error" in access) {
      return json({ error: "You cannot stream to this batch" }, access.status === 500 ? 503 : 404);
    }
  }

  const now = new Date();
  const { error: cleanupError } = await serviceRole
    .from("brewcam_sessions")
    .delete()
    .lt("expires_at", now.toISOString());
  if (cleanupError) {
    console.error("Could not remove expired BrewCam sessions", cleanupError);
    return json({ error: "Could not start BrewCam" }, 503);
  }

  const { error: previousError } = await serviceRole
    .from("brewcam_sessions")
    .delete()
    .eq("connect_session_id", result.auth.sessionId)
    .eq("camera_key", cameraKey);
  if (previousError) {
    console.error("Could not replace the previous BrewCam session", previousError);
    return json({ error: "Could not start BrewCam" }, 503);
  }

  const { count: activeCount, error: countError } = await serviceRole
    .from("brewcam_sessions")
    .select("id", { count: "exact", head: true })
    .eq("connect_session_id", result.auth.sessionId)
    .is("ended_at", null)
    .gt("expires_at", now.toISOString());
  if (countError) {
    console.error("Could not count active BrewCam sessions", countError);
    return json({ error: "Could not start BrewCam" }, 503);
  }
  if ((activeCount ?? 0) >= MAX_CAMERAS_PER_CONNECT) {
    // Cameras left from a Connect that was closed abruptly are gone after a minute.
    await confirmUserCameras(serviceRole, result.auth.userId);
    return json({ error: "Stop sharing another camera first" }, 409);
  }

  const expiresAt = new Date(now.getTime() + POLLED_TTL_MS).toISOString();
  if (!choosesBatch) {
    const { data: camera, error: cameraError } = await serviceRole
      .from("brewcam_cameras")
      .select("id, batch_id")
      .eq("user_id", result.auth.userId)
      .eq("camera_key", cameraKey)
      .maybeSingle();
    const batches = camera?.batch_id ? await listActiveBatches(serviceRole, result.auth.userId) : [];
    if (cameraError || !batches) {
      if (cameraError) console.error("Could not load the BrewCam camera", cameraError);
      return json({ error: "Could not start BrewCam" }, 503);
    }
    if (camera?.batch_id && !batches.some((batch) => batch.id === camera.batch_id)) {
      const { error } = await serviceRole.rpc("set_brewcam_camera_batch", {
        p_user_id: result.auth.userId,
        p_camera_id: camera.id,
        p_batch_id: null,
      });
      if (error) {
        console.error("Could not free a BrewCam camera", error);
        return json({ error: "Could not start BrewCam" }, 503);
      }
    }
    const { data: sessionId, error: startError } = await serviceRole.rpc("start_brewcam_camera", {
      p_user_id: result.auth.userId,
      p_connect_session_id: result.auth.sessionId,
      p_camera_key: cameraKey,
      p_name: cameraName,
      p_computer_name: result.auth.computerName,
      p_expires_at: expiresAt,
    });
    if (startError || !sessionId) {
      console.error("Could not create BrewCam session", startError);
      return json({ error: "Could not start BrewCam" }, 503);
    }
    return json({ sessionId, signal: signalAccess(sessionId) }, 201);
  }

  const { data: session, error: insertError } = await serviceRole
    .from("brewcam_sessions")
    .insert({
      user_id: result.auth.userId,
      batch_id: batchId,
      connect_session_id: result.auth.sessionId,
      camera_key: cameraKey,
      camera_name: cameraName,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (insertError || !session) {
    console.error("Could not create BrewCam session", insertError);
    return json({ error: "Could not start BrewCam" }, 503);
  }

  return json({ sessionId: session.id }, 201);
}
