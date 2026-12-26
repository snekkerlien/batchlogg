import { NextResponse } from "next/server";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { POLLED_TTL_MS, SIGNALED_TTL_MS } from "@/lib/brewcam/signal";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SDP_LENGTH = 48_000;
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
    .select("id, batch_id, camera_id, viewer_id, offer, answer, expires_at, batch:batches(name)")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("connect_session_id", connectSessionId)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
}

async function keepShared(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  sessionId: string,
  connectSessionId: string,
  ttlMs = POLLED_TTL_MS
) {
  return serviceRole
    .from("brewcam_sessions")
    .update({ expires_at: new Date(Date.now() + ttlMs).toISOString() })
    .eq("id", sessionId)
    .eq("connect_session_id", connectSessionId);
}

// Returns the response to send when the camera can not go on, or "freed" when it can go on without a batch.
async function verifyBatch(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string,
  session: { batch_id: string | null; camera_id: string | null }
): Promise<NextResponse | "freed" | null> {
  if (!session.batch_id) return null;
  const access = await getAccessibleBatches(serviceRole, userId, [session.batch_id]);
  if ("error" in access) {
    if (session.camera_id && access.status === 404) {
      const { error } = await serviceRole.rpc("set_brewcam_camera_batch", {
        p_user_id: userId,
        p_camera_id: session.camera_id,
        p_batch_id: null,
      });
      if (!error) return "freed";
      console.error("Could not free a BrewCam camera", error);
      return json({ error: "Could not verify batch access" }, 503);
    }
    return json(
      { error: "You cannot access this batch" },
      access.status === 500 ? 503 : 404
    );
  }
  return null;
}

// Cameras whose batch is chosen in Batchlogg can have several viewers, which are listed. An offer is gone
// once it has been answered. Connect 0.1.4 and older get their single viewer. With ?keep=1 this also keeps
// the camera shared, so Connect 0.1.8 and newer don't need the PUT request below. ?keep=signal keeps it
// shared for longer: that Connect is connected to Supabase Realtime and is told when to ask again.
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

  const denied = await verifyBatch(serviceRole, result.auth.userId, session);
  if (denied && denied !== "freed") return denied;
  const keep = new URL(_request.url).searchParams.get("keep");
  if (keep === "1" || keep === "signal") {
    const { error: keepError } = await keepShared(
      serviceRole,
      params.id,
      result.auth.sessionId,
      keep === "signal" ? SIGNALED_TTL_MS : POLLED_TTL_MS
    );
    if (keepError) {
      console.error("Could not update BrewCam heartbeat", keepError);
      return json({ error: "Could not keep BrewCam active" }, 503);
    }
  }
  if (denied === "freed") return json({ viewers: [], batchName: null });
  if (!session.camera_id) return json({ offer: session.offer, viewerId: session.viewer_id });

  const { data: viewers, error: viewersError } = await serviceRole
    .from("brewcam_viewers")
    .select("viewer_id, offer")
    .eq("session_id", params.id);
  if (viewersError) {
    console.error("Could not load BrewCam viewers", viewersError);
    return json({ error: "Could not load BrewCam session" }, 503);
  }
  const batch = session.batch as unknown as { name: string | null } | null;
  return json({
    viewers: (viewers ?? []).map((viewer) => ({ viewerId: viewer.viewer_id, offer: viewer.offer })),
    batchName: batch ? batch.name || "Untitled batch" : null,
  });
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
  const viewerId = (body as Record<string, unknown>).viewerId;
  if (
    !session?.batch_id ||
    (session.camera_id
      ? typeof viewerId !== "string" || !UUID_PATTERN.test(viewerId)
      : !session.viewer_id || !session.offer)
  ) {
    return json({ error: "No viewer is waiting for this camera" }, 409);
  }

  const denied = await verifyBatch(serviceRole, result.auth.userId, session);
  if (denied === "freed") return json({ error: "Viewer is no longer waiting" }, 409);
  if (denied) return denied;
  if (session.camera_id) {
    const { data: answered, error: answerError } = await serviceRole
      .from("brewcam_viewers")
      .update({ answer, offer: null })
      .eq("session_id", params.id)
      .eq("viewer_id", viewerId)
      .not("offer", "is", null)
      .select("viewer_id")
      .maybeSingle();
    if (answerError) {
      console.error("Could not save BrewCam answer", answerError);
      return json({ error: "Could not save BrewCam answer" }, 503);
    }
    if (!answered) return json({ error: "Viewer is no longer waiting" }, 409);
    return json({ success: true });
  }
  const { data: updated, error } = await serviceRole
    .from("brewcam_sessions")
    .update({
      answer,
      offer: null,
      expires_at: new Date(Date.now() + POLLED_TTL_MS).toISOString(),
    })
    .eq("id", params.id)
    .eq("connect_session_id", result.auth.sessionId)
    .eq("viewer_id", session.viewer_id)
    .eq("batch_id", session.batch_id)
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
  const denied = await verifyBatch(serviceRole, result.auth.userId, session);
  if (denied && denied !== "freed") return denied;

  const { error } = await keepShared(serviceRole, params.id, result.auth.sessionId);
  if (error) {
    console.error("Could not update BrewCam heartbeat", error);
    return json({ error: "Could not keep BrewCam active" }, 503);
  }
  return json({ success: true });
}

// With ?viewerId, frees the place of a viewer who is gone. Otherwise stops sharing the camera.
export async function DELETE(_request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const viewerId = new URL(_request.url).searchParams.get("viewerId");
  if (viewerId !== null && !UUID_PATTERN.test(viewerId)) return json({ error: "Invalid viewer ID" }, 400);
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, _request);
  if ("response" in result) return result.response;
  if (viewerId) {
    const { data: session, error: loadError } = await loadHostSession(
      serviceRole,
      params.id,
      result.auth.userId,
      result.auth.sessionId
    );
    const { error } = session
      ? await serviceRole
          .from("brewcam_viewers")
          .delete()
          .eq("session_id", params.id)
          .eq("viewer_id", viewerId)
      : { error: loadError };
    if (error) {
      console.error("Could not release a BrewCam viewer", error);
      return json({ error: "Could not release the viewer" }, 503);
    }
    return json({ success: true });
  }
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
