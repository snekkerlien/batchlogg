import { NextResponse } from "next/server";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SDP_LENGTH = 48_000;
const SESSION_TTL_MS = 60_000;
type RouteContext = { params: { id: string } };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readJson(request: Request): Promise<unknown | null> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_SDP_LENGTH + 1024) return null;
  try {
    const text = await request.text();
    if (text.length > MAX_SDP_LENGTH + 1024) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function loadHostSession(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  sessionId: string,
  userId: string,
  connectSessionId: string
) {
  return serviceRole
    .from("brewcam_sessions")
    .select("id, batch_id, viewer_id, offer, answer, expires_at")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("connect_session_id", connectSessionId)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
}

async function verifyBatch(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string,
  batchId: string
) {
  const access = await getAccessibleBatches(serviceRole, userId, [batchId]);
  if ("error" in access) {
    return json(
      { error: "You cannot access this batch" },
      access.status === 500 ? 503 : 404
    );
  }
  return null;
}

export async function GET(_request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, _request);
  if ("response" in result) return result.response;

  const { data: session, error } = await loadHostSession(
    serviceRole,
    params.id,
    result.auth.userId,
    result.auth.sessionId
  );
  if (error) {
    console.error("Could not load BrewCam session offer", error);
    return json({ error: "Could not load BrewCam session" }, 503);
  }
  if (!session) return json({ error: "BrewCam session expired" }, 404);

  const denied = await verifyBatch(serviceRole, result.auth.userId, session.batch_id);
  if (denied) return denied;
  return json({ offer: session.offer, viewerId: session.viewer_id });
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  const body = await readJson(request);
  if (!body) return json({ error: "Invalid JSON body" }, 400);
  const answer =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).answer
      : null;
  if (
    !answer ||
    typeof answer !== "object" ||
    Array.isArray(answer) ||
    (answer as Record<string, unknown>).type !== "answer" ||
    typeof (answer as Record<string, unknown>).sdp !== "string" ||
    ((answer as Record<string, unknown>).sdp as string).length > MAX_SDP_LENGTH ||
    !((answer as Record<string, unknown>).sdp as string).startsWith("v=0")
  ) {
    return json({ error: "Invalid WebRTC answer" }, 400);
  }

  const { data: session, error: loadError } = await loadHostSession(
    serviceRole,
    params.id,
    result.auth.userId,
    result.auth.sessionId
  );
  if (loadError) {
    console.error("Could not verify BrewCam answer target", loadError);
    return json({ error: "Could not save BrewCam answer" }, 503);
  }
  if (!session || !session.viewer_id || !session.offer) {
    return json({ error: "No viewer is waiting for this camera" }, 409);
  }

  const denied = await verifyBatch(serviceRole, result.auth.userId, session.batch_id);
  if (denied) return denied;
  const { data: updated, error } = await serviceRole
    .from("brewcam_sessions")
    .update({
      answer,
      offer: null,
      expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
    })
    .eq("id", params.id)
    .eq("connect_session_id", result.auth.sessionId)
    .eq("viewer_id", session.viewer_id)
    .not("offer", "is", null)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not save BrewCam answer", error);
    return json({ error: "Could not save BrewCam answer" }, 503);
  }
  if (!updated) return json({ error: "Viewer is no longer waiting" }, 409);
  return json({ success: true });
}

export async function PUT(_request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, _request);
  if ("response" in result) return result.response;

  const { data: session, error: loadError } = await loadHostSession(
    serviceRole,
    params.id,
    result.auth.userId,
    result.auth.sessionId
  );
  if (loadError) {
    console.error("Could not verify BrewCam heartbeat", loadError);
    return json({ error: "Could not keep BrewCam active" }, 503);
  }
  if (!session) return json({ error: "BrewCam session expired" }, 404);
  const denied = await verifyBatch(serviceRole, result.auth.userId, session.batch_id);
  if (denied) return denied;

  const { error } = await serviceRole
    .from("brewcam_sessions")
    .update({ expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString() })
    .eq("id", params.id)
    .eq("connect_session_id", result.auth.sessionId);
  if (error) {
    console.error("Could not update BrewCam heartbeat", error);
    return json({ error: "Could not keep BrewCam active" }, 503);
  }
  return json({ success: true });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, _request);
  if ("response" in result) return result.response;
  const { error } = await serviceRole
    .from("brewcam_sessions")
    .delete()
    .eq("id", params.id)
    .eq("user_id", result.auth.userId)
    .eq("connect_session_id", result.auth.sessionId);
  if (error) {
    console.error("Could not stop BrewCam session", error);
    return json({ error: "Could not stop BrewCam" }, 503);
  }
  return json({ success: true });
}
