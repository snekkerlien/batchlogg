import { NextRequest, NextResponse } from "next/server";
import { EDITABLE_CONTAINER_FIELDS, validateContainer } from "@/lib/taproom/containers";
import { setContainerScale } from "@/lib/taproom/scaleLevels";
import {
  authorizeTaproomRequest,
  checkScaleChoice,
  CONTAINER_COLUMNS,
  ownsBatch,
} from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const { serviceRole, user } = access;
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Keg or cylinder not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { data: existing, error: loadError } = await serviceRole
    .from("taproom_containers")
    .select(CONTAINER_COLUMNS)
    .eq("id", params.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (loadError) {
    console.error("Could not load taproom container", loadError);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Keg or cylinder not found" }, { status: 404 });
  }

  const merged: Record<string, unknown> = {};
  for (const field of EDITABLE_CONTAINER_FIELDS) {
    merged[field] = field in body ? body[field] : existing[field];
  }
  const result = validateContainer(existing.kind, merged);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });

  const scaleId = body.scale_id;
  const scaleProblem = await checkScaleChoice(serviceRole, user.id, scaleId);
  if (scaleProblem) return scaleProblem;

  try {
    if (
      result.value.batch_id &&
      result.value.batch_id !== existing.batch_id &&
      !(await ownsBatch(serviceRole, user.id, result.value.batch_id))
    ) {
      return NextResponse.json({ error: "Choose a valid batch" }, { status: 400 });
    }
  } catch (batchError) {
    console.error("Could not verify keg batch", batchError);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }

  const now = new Date().toISOString();
  const levelChanged =
    result.value.remaining !== Number(existing.remaining) ||
    result.value.capacity !== Number(existing.capacity);
  const { data, error } = await serviceRole
    .from("taproom_containers")
    .update({
      ...result.value,
      updated_at: now,
      ...(levelChanged ? { level_source: "manual", level_updated_at: now } : {}),
    })
    .eq("id", params.id)
    .eq("user_id", user.id)
    .select(CONTAINER_COLUMNS)
    .single();
  if (error || !data) {
    console.error("Could not update taproom container", error);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }
  if (scaleId === undefined) return NextResponse.json({ container: data });
  if (!(await setContainerScale(serviceRole, user.id, data, scaleId))) {
    return NextResponse.json(
      { container: data, warning: "The keg was saved, but the scale could not be changed" }
    );
  }
  // The scale may have updated the level.
  const { data: weighed } = await serviceRole
    .from("taproom_containers")
    .select(CONTAINER_COLUMNS)
    .eq("id", data.id)
    .maybeSingle();
  return NextResponse.json({ container: weighed ?? data });
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Keg or cylinder not found" }, { status: 404 });
  }

  const { data, error } = await access.serviceRole
    .from("taproom_containers")
    .delete()
    .eq("id", params.id)
    .eq("user_id", access.user.id)
    .select("id");
  if (error) {
    console.error("Could not delete taproom container", error);
    return NextResponse.json({ error: "Could not delete the keg or cylinder" }, { status: 500 });
  }
  if (!data?.length) {
    return NextResponse.json({ error: "Keg or cylinder not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
