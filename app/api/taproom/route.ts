import { NextRequest, NextResponse } from "next/server";
import {
  EDITABLE_CONTAINER_FIELDS,
  isContainerKind,
  MAX_TAPROOM_CONTAINERS,
  validateContainer,
} from "@/lib/taproom/containers";
import { loadScales, setContainerScale } from "@/lib/taproom/scaleLevels";
import { loadLabelUrls } from "@/lib/taproom/tapList";
import {
  authorizeTaproomRequest,
  checkScaleChoice,
  CONTAINER_COLUMNS,
  ownsBatch,
  SETTINGS_COLUMNS,
  toTaproomSettings,
} from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH_COLUMNS = "id, name, abv, ebc, beer_style, keg_volume_l, packaged_volume_l, packaging_method, status, packaged_at";
const RECENT_POURS = 10;

export async function GET() {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const { serviceRole, user } = access;

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [containersResult, batchesResult, scales, settingsResult, poursResult, emptiedResult] = await Promise.all([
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
    serviceRole.from("taproom_settings").select(SETTINGS_COLUMNS).eq("user_id", user.id).maybeSingle(),
    serviceRole
      .from("taproom_pours")
      .select("id, container_id, amount_l, by_guest, created_at")
      .eq("user_id", user.id)
      .gt("created_at", dayAgo)
      .order("created_at", { ascending: false })
      .limit(RECENT_POURS),
    serviceRole
      .from("taproom_keg_history")
      .select("batch_id")
      .eq("user_id", user.id)
      .not("batch_id", "is", null)
      .order("emptied_at", { ascending: false })
      .limit(200),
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

  const labelUrls = await loadLabelUrls(serviceRole, linkedIds);

  // Pouring and sharing are left out rather than failing the page when they cannot be loaded.
  const extrasError = settingsResult.error ?? poursResult.error ?? emptiedResult.error;
  if (extrasError) console.error("Could not load Taproom pours and settings", extrasError);
  return NextResponse.json({
    containers,
    batches,
    labelUrls,
    scales: scales ?? [],
    settings: extrasError ? null : toTaproomSettings(settingsResult.data),
    recentPours: poursResult.data ?? [],
    emptiedBatchIds: [...new Set((emptiedResult.data ?? []).map((row) => row.batch_id))],
  });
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
