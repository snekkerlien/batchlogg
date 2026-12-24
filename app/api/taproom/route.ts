import { NextRequest, NextResponse } from "next/server";
import { LABEL_DESIGN_BUCKET } from "@/lib/labels/labelDesigns";
import {
  EDITABLE_CONTAINER_FIELDS,
  isContainerKind,
  MAX_TAPROOM_CONTAINERS,
  validateContainer,
} from "@/lib/taproom/containers";
import { loadScales, setContainerScale } from "@/lib/taproom/scaleLevels";
import {
  authorizeTaproomRequest,
  checkScaleChoice,
  CONTAINER_COLUMNS,
  ownsBatch,
} from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH_COLUMNS = "id, name, abv, ebc, beer_style, keg_volume_l, status, packaged_at";
const LABEL_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function GET() {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const { serviceRole, user } = access;

  const [containersResult, batchesResult, scales] = await Promise.all([
    serviceRole
      .from("taproom_containers")
      .select(CONTAINER_COLUMNS)
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    serviceRole
      .from("batches")
      .select(BATCH_COLUMNS)
      .eq("user_id", user.id)
      .order("startdato", { ascending: false, nullsFirst: false })
      .limit(100),
    loadScales(serviceRole, user.id),
  ]);
  if (containersResult.error || batchesResult.error) {
    console.error("Could not load the taproom", containersResult.error ?? batchesResult.error);
    return NextResponse.json({ error: "Could not load the taproom" }, { status: 500 });
  }

  const containers = containersResult.data ?? [];
  const batches = batchesResult.data ?? [];
  const linkedIds = [
    ...new Set(containers.map((row) => row.batch_id).filter((id): id is string => Boolean(id))),
  ];

  // Linked batches may be older than the 100 most recent ones offered in the picker.
  const knownIds = new Set(batches.map((batch) => batch.id));
  const missingIds = linkedIds.filter((id) => !knownIds.has(id));
  if (missingIds.length) {
    const { data, error } = await serviceRole
      .from("batches")
      .select(BATCH_COLUMNS)
      .eq("user_id", user.id)
      .in("id", missingIds);
    if (error) {
      console.error("Could not load batches linked to kegs", error);
      return NextResponse.json({ error: "Could not load the taproom" }, { status: 500 });
    }
    batches.push(...(data ?? []));
  }

  const labelUrls: Record<string, string> = {};
  if (linkedIds.length) {
    const { data: labels, error } = await serviceRole
      .from("batch_label_designs")
      .select("batch_id, object_path, content_type")
      .in("batch_id", linkedIds);
    if (error) {
      console.error("Could not load keg label designs", error);
    } else {
      await Promise.all(
        (labels ?? [])
          .filter((label) => LABEL_IMAGE_TYPES.has(label.content_type))
          .map(async (label) => {
            const { data } = await serviceRole.storage
              .from(LABEL_DESIGN_BUCKET)
              .createSignedUrl(label.object_path, 3600);
            if (data?.signedUrl) labelUrls[label.batch_id] = data.signedUrl;
          })
      );
    }
  }

  return NextResponse.json({ containers, batches, labelUrls, scales: scales ?? [] });
}

export async function POST(request: NextRequest) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const { serviceRole, user } = access;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  if (!isContainerKind(body.kind)) {
    return NextResponse.json({ error: "Choose a keg or a gas cylinder" }, { status: 400 });
  }

  const input = Object.fromEntries(EDITABLE_CONTAINER_FIELDS.map((field) => [field, body[field]]));
  const result = validateContainer(body.kind, input);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: 400 });

  const scaleId = body.scale_id;
  const scaleProblem = await checkScaleChoice(serviceRole, user.id, scaleId);
  if (scaleProblem) return scaleProblem;

  const { count, error: countError } = await serviceRole
    .from("taproom_containers")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);
  if (countError) {
    console.error("Could not count taproom containers", countError);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }
  if ((count ?? 0) >= MAX_TAPROOM_CONTAINERS) {
    return NextResponse.json(
      { error: "Your taproom can hold up to 40 kegs and gas cylinders" },
      { status: 409 }
    );
  }

  try {
    if (result.value.batch_id && !(await ownsBatch(serviceRole, user.id, result.value.batch_id))) {
      return NextResponse.json({ error: "Choose a valid batch" }, { status: 400 });
    }
  } catch (batchError) {
    console.error("Could not verify keg batch", batchError);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }

  const { data, error } = await serviceRole
    .from("taproom_containers")
    .insert({
      ...result.value,
      kind: body.kind,
      user_id: user.id,
      level_source: "manual",
      level_updated_at: new Date().toISOString(),
    })
    .select(CONTAINER_COLUMNS)
    .single();
  if (error || !data) {
    console.error("Could not create taproom container", error);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }
  if (scaleId === undefined) return NextResponse.json({ container: data }, { status: 201 });
  if (!(await setContainerScale(serviceRole, user.id, data, scaleId))) {
    return NextResponse.json(
      { container: data, warning: "The keg was saved, but the scale could not be changed" }, { status: 201 }
    );
  }
  // The scale may have updated the level.
  const { data: weighed } = await serviceRole
    .from("taproom_containers")
    .select(CONTAINER_COLUMNS)
    .eq("id", data.id)
    .maybeSingle();
  return NextResponse.json({ container: weighed ?? data }, { status: 201 });
}
