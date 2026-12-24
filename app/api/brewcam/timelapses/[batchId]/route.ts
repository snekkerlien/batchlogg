import { NextResponse } from "next/server";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { PICTURE_BUCKET, removePictureFiles } from "@/lib/brewcam/pictureFiles";
import { isUuid } from "@/lib/connect/readings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LINK_SECONDS = 6 * 60 * 60;

type RouteContext = { params: { batchId: string } };
type TimelapseCamera = { id: string; name: string; pictures: { url: string; takenAt: string }[] };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function authorize(batchId: string) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: json({ error: "Authentication required" }, 401) };
  if (!isUuid(batchId)) return { response: json({ error: "Invalid batch ID" }, 400) };
  const access = await getAccessibleBatches(serviceRole, user.id, [batchId]);
  if ("error" in access) {
    return {
      response:
        access.status === 500
          ? json({ error: "Could not load the timelapse" }, 503)
          : json({ error: "Batch not found" }, 404),
    };
  }
  return { serviceRole, isOwner: access.batches[0].user_id === user.id };
}

export async function GET(_request: Request, { params }: RouteContext) {
  const auth = await authorize(params.batchId);
  if ("response" in auth) return auth.response;
  const { serviceRole, isOwner } = auth;

  const [batch, pictures] = await Promise.all([
    serviceRole.from("batches").select("startdato").eq("id", params.batchId).single(),
    serviceRole
      .from("brewcam_pictures")
      .select("object_path, taken_at, camera:brewcam_cameras(id, name)")
      .eq("batch_id", params.batchId)
      .order("taken_at"),
  ]);
  if (batch.error || pictures.error) {
    console.error("Could not load a timelapse", batch.error ?? pictures.error);
    return json({ error: "Could not load the timelapse" }, 503);
  }

  const cameras = new Map<string, TimelapseCamera>();
  if (pictures.data.length) {
    const { data: links, error } = await serviceRole.storage
      .from(PICTURE_BUCKET)
      .createSignedUrls(pictures.data.map((picture) => picture.object_path), LINK_SECONDS);
    if (error) {
      console.error("Could not create links to timelapse pictures", error);
      return json({ error: "Could not load the timelapse" }, 503);
    }
    const urls = new Map(links.map((link) => [link.path, link.signedUrl]));
    for (const picture of pictures.data) {
      const url = urls.get(picture.object_path);
      const camera = picture.camera as unknown as { id: string; name: string };
      if (!url) continue;
      const entry = cameras.get(camera.id) ?? { ...camera, pictures: [] };
      entry.pictures.push({ url, takenAt: picture.taken_at });
      cameras.set(camera.id, entry);
    }
  }
  return json({ startDate: batch.data.startdato, cameras: [...cameras.values()], canDelete: isOwner });
}

// Deletes the pictures so far. If the switch is still on in Connect, a new timelapse starts.
export async function DELETE(_request: Request, { params }: RouteContext) {
  const auth = await authorize(params.batchId);
  if ("response" in auth) return auth.response;
  if (!auth.isOwner) return json({ error: "Only the owner of the batch can delete its timelapse" }, 403);

  const { error } = await auth.serviceRole
    .from("brewcam_timelapses")
    .delete()
    .eq("batch_id", params.batchId);
  if (error) {
    console.error("Could not delete a timelapse", error);
    return json({ error: "Could not delete the timelapse" }, 503);
  }
  await removePictureFiles(auth.serviceRole, [params.batchId]);
  return json({ success: true });
}
