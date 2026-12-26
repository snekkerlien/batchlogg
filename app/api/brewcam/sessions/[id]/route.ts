import { NextResponse } from "next/server";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { authenticateBrewCamViewer } from "@/lib/brewcam/auth";
import { confirmSharing } from "@/lib/brewcam/signal";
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

async function loadSession(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  id: string
) {
  return serviceRole
    .from("brewcam_sessions")
    .select("id, batch_id, camera_id, viewer_id, offer, answer, expires_at")
    .eq("id", id)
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

export async function POST(request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const auth = await authenticateBrewCamViewer();
  if ("response" in auth) return auth.response;
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid WebRTC offer" }, 400);
  }

  const values = body as Record<string, unknown>;
  const viewerId = typeof values.viewerId === "string" ? values.viewerId : "";
  const offer = values.offer;
  if (
    !UUID_PATTERN.test(viewerId) ||
    !offer ||
    typeof offer !== "object" ||
    Array.isArray(offer) ||
    (offer as Record<string, unknown>).type !== "offer" ||
    typeof (offer as Record<string, unknown>).sdp !== "string" ||
    ((offer as Record<string, unknown>).sdp as string).length > MAX_SDP_LENGTH ||
    !((offer as Record<string, unknown>).sdp as string).startsWith("v=0")
  ) {
    return json({ error: "Invalid WebRTC offer" }, 400);
  }

  const { data: session, error: loadError } = await loadSession(auth.serviceRole, params.id);
  if (loadError) {
    console.error("Could not verify BrewCam offer target", loadError);
    return json({ error: "Could not start camera view" }, 503);
  }
  if (!session?.batch_id) return json({ error: "Camera is no longer available" }, 404);
  const denied = await verifyBatch(auth.serviceRole, auth.user.id, session.batch_id);
  if (denied) return denied;
  if (session.camera_id) {
    const { data: joined, error } = await auth.serviceRole.rpc("join_brewcam", {
      p_session_id: params.id,
      p_batch_id: session.batch_id,
      p_viewer_id: viewerId,
      p_user_id: auth.user.id,
      p_offer: offer,
    });
    if (error) {
      console.error("Could not save BrewCam offer", error);
      return json({ error: "Could not start camera view" }, 503);
    }
    // Also when it is full, since Connect frees the places of viewers who are gone.
    if (joined !== "gone") await confirmSharing(auth.serviceRole, [session]);
    if (joined === "full") return json({ error: "This camera already has two viewers", limit: 2 }, 409);
    if (joined !== "ok") return json({ error: "Camera is no longer available" }, 404);
    return json({ success: true });
  }
  if (session.viewer_id && session.viewer_id !== viewerId) {
    return json({ error: "This camera is already being viewed" }, 409);
  }

  let update = auth.serviceRole
    .from("brewcam_sessions")
    .update({
      viewer_id: viewerId,
      offer,
      answer: null,
    })
    .eq("id", params.id)
    // The camera can be moved to another batch, which this viewer may not see, while this runs.
    .eq("batch_id", session.batch_id)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString());
  if (session.viewer_id) update = update.eq("viewer_id", viewerId);
  else update = update.is("viewer_id", null);
  const { data: updated, error } = await update.select("id").maybeSingle();
  if (error) {
    console.error("Could not save BrewCam offer", error);
    return json({ error: "Could not start camera view" }, 503);
  }
  if (!updated) return json({ error: "This camera is already being viewed" }, 409);
  return json({ success: true });
}

export async function GET(request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const viewerId = new URL(request.url).searchParams.get("viewerId") ?? "";
  if (!UUID_PATTERN.test(viewerId)) return json({ error: "Invalid viewer ID" }, 400);

  const auth = await authenticateBrewCamViewer();
  if ("response" in auth) return auth.response;
  const { data: session, error } = await loadSession(auth.serviceRole, params.id);
  if (error) {
    console.error("Could not load BrewCam answer", error);
    return json({ error: "Could not load camera answer" }, 503);
  }
  if (!session?.batch_id || (!session.camera_id && session.viewer_id !== viewerId)) {
    return json({ error: "Camera view expired" }, 404);
  }
  const denied = await verifyBatch(auth.serviceRole, auth.user.id, session.batch_id);
  if (denied) return denied;

  if (session.camera_id) {
    const { data: viewer, error: viewerError } = await auth.serviceRole
      .from("brewcam_viewers")
      .select("answer")
      .eq("session_id", params.id)
      .eq("viewer_id", viewerId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (viewerError) {
      console.error("Could not load BrewCam answer", viewerError);
      return json({ error: "Could not load camera answer" }, 503);
    }
    return viewer ? json({ answer: viewer.answer }) : json({ error: "Camera view expired" }, 404);
  }

  if (!session.answer) return json({ answer: null });
  const { error: clearError } = await auth.serviceRole
    .from("brewcam_sessions")
    .update({ answer: null })
    .eq("id", params.id)
    .eq("batch_id", session.batch_id)
    .eq("viewer_id", viewerId);
  if (clearError) {
    console.error("Could not clear delivered BrewCam answer", clearError);
    return json({ error: "Could not finish camera connection" }, 503);
  }
  return json({ answer: session.answer });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) return json({ error: "Invalid session ID" }, 400);
  const viewerId = new URL(request.url).searchParams.get("viewerId") ?? "";
  if (!UUID_PATTERN.test(viewerId)) return json({ error: "Invalid viewer ID" }, 400);
  const auth = await authenticateBrewCamViewer();
  if ("response" in auth) return auth.response;
  const { data: session, error: loadError } = await loadSession(auth.serviceRole, params.id);
  if (loadError) {
    console.error("Could not verify BrewCam viewer", loadError);
    return json({ error: "Could not stop camera view" }, 503);
  }
  if (session?.camera_id) {
    const { error } = await auth.serviceRole
      .from("brewcam_viewers")
      .delete()
      .eq("session_id", params.id)
      .eq("viewer_id", viewerId)
      .eq("user_id", auth.user.id);
    if (error) {
      console.error("Could not release BrewCam viewer", error);
      return json({ error: "Could not stop camera view" }, 503);
    }
    return json({ success: true });
  }
  if (!session || session.viewer_id !== viewerId) return json({ success: true });
  const denied = await verifyBatch(auth.serviceRole, auth.user.id, session.batch_id);
  if (denied) return denied;
  const { error } = await auth.serviceRole
    .from("brewcam_sessions")
    .update({ viewer_id: null, offer: null, answer: null })
    .eq("id", params.id)
    .eq("viewer_id", viewerId);
  if (error) {
    console.error("Could not release BrewCam viewer", error);
    return json({ error: "Could not stop camera view" }, 503);
  }
  return json({ success: true });
}
