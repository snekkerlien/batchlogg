import { NextResponse } from "next/server";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { listActiveBatches } from "@/lib/connect/batches";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tells Connect which batch each camera is on, so it can show who will see the video before it is shared.
export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  const [{ data, error }, batches] = await Promise.all([
    serviceRole
      .from("brewcam_cameras")
      .select("camera_key, batch_id")
      .eq("user_id", result.auth.userId)
      .not("batch_id", "is", null),
    listActiveBatches(serviceRole, result.auth.userId),
  ]);
  if (error || !batches) {
    if (error) console.error("Could not load BrewCam cameras", error);
    return NextResponse.json({ error: "Could not load BrewCam cameras" }, { status: 503 });
  }
  const names = new Map(batches.map((batch) => [batch.id, batch.name]));
  return NextResponse.json(
    {
      cameras: (data ?? [])
        .filter((camera) => names.has(camera.batch_id))
        .map((camera) => ({ cameraKey: camera.camera_key, batchName: names.get(camera.batch_id) })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
