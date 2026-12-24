import { NextResponse } from "next/server";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { isUuid } from "@/lib/connect/readings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Which of the user's batches have a timelapse. With ?batchId, whether that batch has one.
export async function GET(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Authentication required" }, 401);

  const batchId = new URL(request.url).searchParams.get("batchId");
  let query = serviceRole
    .from("brewcam_timelapses")
    .select("batch_id, batch:batches!inner(user_id)")
    .order("created_at", { ascending: false });
  if (batchId === null) {
    query = query.eq("batch.user_id", user.id);
  } else {
    if (!isUuid(batchId)) return json({ error: "Invalid batch ID" }, 400);
    const access = await getAccessibleBatches(serviceRole, user.id, [batchId]);
    if ("error" in access) {
      return access.status === 500
        ? json({ error: "Could not load the timelapse" }, 503)
        : json({ error: "Batch not found" }, 404);
    }
    query = query.eq("batch_id", batchId);
  }
  const { data, error } = await query;
  if (error) {
    console.error("Could not list timelapses", error);
    return json({ error: "Could not load the timelapse" }, 503);
  }
  return json({ batchIds: (data ?? []).map((timelapse) => timelapse.batch_id) });
}
