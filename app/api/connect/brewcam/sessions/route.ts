import { NextResponse } from "next/server";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_TTL_MS = 60_000;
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

export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid session details" }, 400);
  }

  const values = body as Record<string, unknown>;
  const batchId = typeof values.batchId === "string" ? values.batchId : "";
  const cameraKey = typeof values.cameraKey === "string" ? values.cameraKey.toLowerCase() : "";
  const cameraName =
    typeof values.cameraName === "string"
      ? values.cameraName.trim().replace(/\s+/g, " ")
      : "";
  if (
    !UUID_PATTERN.test(batchId) ||
    !UUID_PATTERN.test(cameraKey) ||
    !cameraName ||
    cameraName.length > 80
  ) {
    return json({ error: "Choose a batch and camera name" }, 400);
  }

  const access = await getAccessibleBatches(serviceRole, result.auth.userId, [batchId]);
  if ("error" in access) {
    return json({ error: "You cannot stream to this batch" }, access.status === 500 ? 503 : 404);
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
    return json({ error: "Stop sharing another camera first" }, 409);
  }

  const { data: session, error: insertError } = await serviceRole
    .from("brewcam_sessions")
    .insert({
      user_id: result.auth.userId,
      batch_id: batchId,
      connect_session_id: result.auth.sessionId,
      camera_key: cameraKey,
      camera_name: cameraName,
      expires_at: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
    })
    .select("id")
    .single();
  if (insertError || !session) {
    console.error("Could not create BrewCam session", insertError);
    return json({ error: "Could not start BrewCam" }, 503);
  }

  return json({ sessionId: session.id }, 201);
}
