import { NextResponse } from "next/server";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { PICTURE_BUCKET } from "@/lib/brewcam/pictureFiles";
import {
  decodePicture,
  FIRST_INTERVAL_MINUTES,
  MAX_PICTURE_BYTES,
  NO_BATCH_RETRY_SECONDS,
  secondsUntilNextPicture,
} from "@/lib/brewcam/pictures";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { isUuid } from "@/lib/connect/readings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_LENGTH = MAX_PICTURE_BYTES * 1.5;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Adds a picture to the timelapse of the batch the camera is on. The answer says when Connect should take
// the next one, also when this one came too early or the camera has no batch.
export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isUuid(params.id)) return json({ error: "Invalid session ID" }, 400);
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_LENGTH) {
    return json({ error: "Invalid picture" }, 400);
  }
  const body: unknown = await request.json().catch(() => null);
  const picture = decodePicture(
    body && typeof body === "object" ? (body as Record<string, unknown>).picture : null
  );
  if (!picture) return json({ error: "Invalid picture" }, 400);

  const { data: session, error: sessionError } = await serviceRole
    .from("brewcam_sessions")
    .select("batch_id, camera_id")
    .eq("id", params.id)
    .eq("user_id", result.auth.userId)
    .eq("connect_session_id", result.auth.sessionId)
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (sessionError) {
    console.error("Could not load the BrewCam session of a picture", sessionError);
    return json({ error: "Could not save the picture" }, 503);
  }
  if (!session) return json({ error: "BrewCam session expired" }, 404);
  const { batch_id: batchId, camera_id: cameraId } = session;
  if (!batchId || !cameraId) return json({ saved: false, nextInSeconds: NO_BATCH_RETRY_SECONDS });

  const access = await getAccessibleBatches(serviceRole, result.auth.userId, [batchId]);
  if ("error" in access) {
    return access.status === 500
      ? json({ error: "Could not save the picture" }, 503)
      : json({ saved: false, nextInSeconds: NO_BATCH_RETRY_SECONDS });
  }

  const [timelapse, last] = await Promise.all([
    serviceRole.from("brewcam_timelapses").select("interval_minutes").eq("batch_id", batchId).maybeSingle(),
    serviceRole
      .from("brewcam_pictures")
      .select("taken_at")
      .eq("batch_id", batchId)
      .eq("camera_id", cameraId)
      .order("taken_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (timelapse.error || last.error) {
    console.error("Could not load the timelapse", timelapse.error ?? last.error);
    return json({ error: "Could not save the picture" }, 503);
  }
  const early = secondsUntilNextPicture(
    last.data?.taken_at ?? null,
    timelapse.data?.interval_minutes ?? FIRST_INTERVAL_MINUTES
  );
  if (early) return json({ saved: false, nextInSeconds: early });

  const bucket = serviceRole.storage.from(PICTURE_BUCKET);
  const path = `${batchId}/${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await bucket.upload(path, picture, { contentType: "image/jpeg" });
  if (uploadError) {
    console.error("Could not store a timelapse picture", uploadError);
    return json({ error: "Could not save the picture" }, 503);
  }
  const { data: added, error: addError } = await serviceRole.rpc("add_brewcam_picture", {
    p_batch_id: batchId,
    p_camera_id: cameraId,
    p_object_path: path,
  });
  const unused: string[] = added?.saved ? added.removed : [path];
  if (unused.length) {
    const { error: cleanupError } = await bucket.remove(unused);
    if (cleanupError) console.error("Could not remove unused timelapse pictures", cleanupError);
  }
  if (addError) {
    console.error("Could not save a timelapse picture", addError);
    return json({ error: "Could not save the picture" }, 503);
  }
  return json({
    saved: added.saved === true,
    nextInSeconds: added.saved ? added.interval_minutes * 60 : NO_BATCH_RETRY_SECONDS,
  });
}
