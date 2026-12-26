import { NextResponse } from "next/server";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { authenticateBrewCamViewer } from "@/lib/brewcam/auth";
import { confirmSharing, needsConfirming } from "@/lib/brewcam/signal";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const batchId = new URL(request.url).searchParams.get("batchId") ?? "";
  if (!UUID_PATTERN.test(batchId)) return json({ error: "Invalid batch ID" }, 400);

  const auth = await authenticateBrewCamViewer();
  if ("response" in auth) return auth.response;
  const access = await getAccessibleBatches(auth.serviceRole, auth.user.id, [batchId]);
  if ("error" in access) {
    return json(
      { error: "You cannot access this batch" },
      access.status === 500 ? 503 : 404
    );
  }

  const now = new Date().toISOString();
  const { data: sessions, error } = await auth.serviceRole
    .from("brewcam_sessions")
    .select("id, camera_name, expires_at")
    .eq("batch_id", batchId)
    .is("ended_at", null)
    .gt("expires_at", now)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) {
    console.error("Could not list BrewCam sessions", error);
    return json({ error: "Could not load BrewCam cameras" }, 503);
  }
  await confirmSharing(
    auth.serviceRole,
    (sessions ?? []).filter((session) => needsConfirming(session.expires_at))
  );
  return json({
    sessions: (sessions ?? []).map((session) => ({
      id: session.id,
      cameraName: session.camera_name,
      expiresAt: session.expires_at,
    })),
  });
}
