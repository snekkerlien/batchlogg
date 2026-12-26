import { NextRequest, NextResponse } from "next/server";
import { isParticipantOnline } from "@/lib/brewing/brewDayChecklist";
import { isBrewDayLive, isBrewDayOpen } from "@/lib/brewDays";
import { brewDayPlan, loadBrewDayHandoff, type BrewDayHandoff } from "@/lib/brewDayHandoff";
import { loadBrewDayRecipe } from "@/lib/brewDayRecipe";
import { settleBrewDayStock, takeBrewDayStock } from "@/lib/brewDayStock";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type RouteContext = { params: { id: string } };

async function authenticate() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }
  return { user, serviceRole };
}

async function loadEventAccess(eventId: string, userId: string) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: event, error: eventError } = await serviceRole
    .from("brew_day_events")
    .select("id, host_id, title, starts_at, ends_at, recipe_id, recipe_snapshot, batch_id, created_at, timer_step_id, timer_started_at, timer_ends_at, timer_started_by")
    .eq("id", eventId)
    .maybeSingle();
  if (eventError) {
    console.error("Could not load Brew Day", eventError);
    return { response: NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 }) };
  }
  if (!event) {
    return { response: NextResponse.json({ error: "Brew Day not found" }, { status: 404 }) };
  }

  const { data: participant, error: participantError } = await serviceRole
    .from("brew_day_participants")
    .select("status")
    .eq("event_id", eventId)
    .eq("user_id", userId)
    .maybeSingle();
  if (participantError) {
    console.error("Could not verify Brew Day access", participantError);
    return { response: NextResponse.json({ error: "Could not verify Brew Day access" }, { status: 500 }) };
  }
  if (!participant || participant.status === "declined") {
    return { response: NextResponse.json({ error: "Brew Day not found" }, { status: 404 }) };
  }

  return {
    event,
    participant,
    serviceRole,
    isHost: event.host_id === userId,
  };
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid Brew Day ID" }, { status: 400 });
  }
  const auth = await authenticate();
  if ("response" in auth) return auth.response;

  const access = await loadEventAccess(params.id, auth.user.id);
  if ("response" in access) return access.response;

  const serverNow = new Date();
  const { error: heartbeatError } = await access.serviceRole
    .from("brew_day_participants")
    .update({ last_seen_at: serverNow.toISOString() })
    .eq("event_id", params.id)
    .eq("user_id", auth.user.id);
  if (heartbeatError) console.error("Could not record Brew Day presence", heartbeatError);

  const [
    { data: participants, error },
    { data: stepProgress, error: stepProgressError },
  ] = await Promise.all([
    access.serviceRole
      .from("brew_day_participants")
      .select("user_id, status, last_seen_at")
      .eq("event_id", params.id)
      .neq("status", "declined"),
    access.serviceRole
      .from("brew_day_step_progress")
      .select("step_id, completed_by, completed_at")
      .eq("event_id", params.id),
  ]);
  if (error || stepProgressError) {
    console.error("Could not load Brew Day participants or progress", error || stepProgressError);
    return NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 });
  }

  const userIds = [...new Set([
    ...(participants ?? []).map((participant) => participant.user_id),
    ...(stepProgress ?? []).map((step) => step.completed_by),
    ...(access.event.timer_started_by ? [access.event.timer_started_by] : []),
  ])];
  const { data: profiles, error: profilesError } = userIds.length
    ? await access.serviceRole.from("profiles").select("id, username, avatar_url").in("id", userIds)
    : { data: [], error: null };
  if (profilesError) {
    console.error("Could not load Brew Day participant names", profilesError);
    return NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 });
  }
  const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
  const avatars = new Map((profiles ?? []).map((profile) => [profile.id, profile.avatar_url as string | null]));
  const { data: linkedBatch, error: linkedBatchError } = access.event.batch_id
    ? await access.serviceRole
        .from("batches")
        .select("id, name")
        .eq("id", access.event.batch_id)
        .eq("user_id", access.event.host_id)
        .maybeSingle()
    : { data: null, error: null };
  if (linkedBatchError) {
    console.error("Could not load the linked Brew Day batch", linkedBatchError);
    return NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 });
  }
  const { data: hostBatches, error: hostBatchesError } = access.isHost
    ? await access.serviceRole
        .from("batches")
        .select("id, name, status")
        .eq("user_id", access.event.host_id)
        .order("startdato", { ascending: false })
        .limit(100)
    : { data: [], error: null };
  if (hostBatchesError) {
    console.error("Could not load batches to link to Brew Day", hostBatchesError);
    return NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 });
  }
  let handoff: BrewDayHandoff | null = null;
  if (access.isHost) {
    try {
      await takeBrewDayStock(access.serviceRole, access.event, () => brewDayPlan(access.serviceRole, access.event));
    } catch (stockError) {
      // The room still works, and it is tried again the next time the room is loaded.
      console.error("Could not take the Brew Day ingredients", stockError);
    }
    try {
      handoff = await loadBrewDayHandoff(access.serviceRole, access.event);
    } catch (handoffError) {
      console.error("Could not load Brew Day batch handoff", handoffError);
      return NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 });
    }
  }

  return NextResponse.json({
    event: {
      ...access.event,
      recipe_snapshot: await loadBrewDayRecipe(access.serviceRole, access.event),
      batch_name: linkedBatch?.name ?? null,
      timer_started_by_name: access.event.timer_started_by
        ? usernames.get(access.event.timer_started_by) ?? "Member"
        : null,
    },
    serverNow: serverNow.toISOString(),
    userId: auth.user.id,
    isHost: access.isHost,
    myStatus: access.participant.status,
    batches: hostBatches ?? [],
    handoff,
    participants: (participants ?? []).map((participant) => ({
      user_id: participant.user_id,
      username: usernames.get(participant.user_id) ?? "Member",
      avatar_url: avatars.get(participant.user_id) ?? null,
      status: participant.status,
      online: participant.user_id === auth.user.id ||
        isParticipantOnline(participant.last_seen_at, serverNow.getTime()),
    })),
    completedSteps: (stepProgress ?? []).map((step) => ({
      step_id: step.step_id,
      completed_by: step.completed_by,
      username: usernames.get(step.completed_by) ?? "Member",
      completed_at: step.completed_at,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid Brew Day ID" }, { status: 400 });
  }
  const auth = await authenticate();
  if ("response" in auth) return auth.response;

  let body: { status?: unknown; batchId?: unknown; action?: unknown };
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    body = parsed as { status?: unknown; batchId?: unknown; action?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (body.action === "end") {
    const { data: event, error: eventError } = await auth.serviceRole
      .from("brew_day_events")
      .select("starts_at, ends_at")
      .eq("id", params.id)
      .eq("host_id", auth.user.id)
      .maybeSingle();
    if (eventError) {
      console.error("Could not load Brew Day to end it", eventError);
      return NextResponse.json({ error: "Could not end the Brew Day" }, { status: 500 });
    }
    if (!event) return NextResponse.json({ error: "Brew Day not found" }, { status: 404 });
    if (!isBrewDayLive(event.starts_at, event.ends_at)) {
      return NextResponse.json({ error: "Only a Brew Day in progress can be ended" }, { status: 409 });
    }
    const endedAt = new Date().toISOString();
    const { error: endError } = await auth.serviceRole
      .from("brew_day_events")
      .update({
        ends_at: endedAt,
        timer_step_id: null,
        timer_started_at: null,
        timer_ends_at: null,
        timer_started_by: null,
      })
      .eq("id", params.id)
      .eq("host_id", auth.user.id)
      .is("ends_at", null);
    if (endError) {
      console.error("Could not end Brew Day", endError);
      return NextResponse.json({ error: "Could not end the Brew Day" }, { status: 500 });
    }
    return NextResponse.json({ endsAt: endedAt });
  }
  if (body.status === "accepted" || body.status === "declined") {
    const { data: participant, error } = await auth.serviceRole
      .from("brew_day_participants")
      .update({ status: body.status })
      .eq("event_id", params.id)
      .eq("user_id", auth.user.id)
      .eq("status", "invited")
      .select("status")
      .maybeSingle();
    if (error) {
      console.error("Could not respond to Brew Day invitation", error);
      return NextResponse.json({ error: "Could not update Brew Day invitation" }, { status: 500 });
    }
    if (!participant) {
      return NextResponse.json({ error: "Brew Day invitation not found" }, { status: 404 });
    }
    return NextResponse.json({ status: participant.status });
  }

  if (body.batchId === undefined) {
    return NextResponse.json({ error: "Choose whether to accept or decline the invitation" }, { status: 400 });
  }
  if (
    body.batchId !== null &&
    body.batchId !== "" &&
    (typeof body.batchId !== "string" || !UUID_PATTERN.test(body.batchId))
  ) {
    return NextResponse.json({ error: "Choose a valid batch" }, { status: 400 });
  }

  const { data: event, error: eventError } = await auth.serviceRole
    .from("brew_day_events")
    .select("id")
    .eq("id", params.id)
    .eq("host_id", auth.user.id)
    .maybeSingle();
  if (eventError) {
    console.error("Could not verify Brew Day ownership", eventError);
    return NextResponse.json({ error: "Could not verify Brew Day ownership" }, { status: 500 });
  }
  if (!event) return NextResponse.json({ error: "Brew Day not found" }, { status: 404 });

  const batchId = typeof body.batchId === "string" && body.batchId ? body.batchId : null;
  let batchUsedInventory = false;
  if (batchId) {
    const { data: batch, error: batchError } = await auth.serviceRole
      .from("batches")
      .select("id, dry_hop_stock")
      .eq("id", batchId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (batchError) {
      console.error("Could not verify the selected batch", batchError);
      return NextResponse.json({ error: "Could not verify the selected batch" }, { status: 500 });
    }
    if (!batch) return NextResponse.json({ error: "Choose one of your own batches" }, { status: 400 });
    // Null for batches started without inventory.
    batchUsedInventory = batch.dry_hop_stock !== null;
  }

  const { error: updateError } = await auth.serviceRole
    .from("brew_day_events")
    .update({ batch_id: batchId })
    .eq("id", params.id)
    .eq("host_id", auth.user.id);
  if (updateError) {
    console.error("Could not update linked Brew Day batch", updateError);
    return NextResponse.json({ error: "Could not update linked batch" }, { status: 500 });
  }
  // A batch that took its own ingredients gets the ones from the Brew Day put back, so they count once.
  if (batchId && !(await settleBrewDayStock(auth.serviceRole, params.id, batchUsedInventory))) {
    return NextResponse.json(
      { error: "The batch was linked, but your inventory could not be updated. Save it again." },
      { status: 500 }
    );
  }
  return NextResponse.json({ batchId });
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid Brew Day ID" }, { status: 400 });
  }
  const auth = await authenticate();
  if ("response" in auth) return auth.response;

  const { data: event, error: eventError } = await auth.serviceRole
    .from("brew_day_events")
    .select("id, ends_at")
    .eq("id", params.id)
    .eq("host_id", auth.user.id)
    .maybeSingle();
  if (eventError) {
    console.error("Could not load Brew Day for deletion", eventError);
    return NextResponse.json({ error: "Could not delete Brew Day" }, { status: 500 });
  }
  if (!event) return NextResponse.json({ error: "Brew Day not found" }, { status: 404 });

  const { data: photos, error: photosError } = await auth.serviceRole
    .from("brew_day_activity")
    .select("object_path")
    .eq("event_id", params.id)
    .not("object_path", "is", null);
  if (photosError) {
    console.error("Could not load Brew Day photos for cleanup", photosError);
    return NextResponse.json({ error: "Could not delete Brew Day" }, { status: 500 });
  }
  const objectPaths = (photos ?? [])
    .map((photo) => photo.object_path)
    .filter((path): path is string => typeof path === "string");
  if (objectPaths.length) {
    const { error: storageError } = await auth.serviceRole.storage
      .from("user-note-images")
      .remove(objectPaths);
    if (storageError) {
      console.error("Could not clean up Brew Day photos", storageError);
      return NextResponse.json({ error: "Could not delete Brew Day photos" }, { status: 500 });
    }
  }

  // The brew was made when the Brew Day has ended, so only an unfinished one puts its ingredients back.
  if (!(await settleBrewDayStock(auth.serviceRole, params.id, isBrewDayOpen(event.ends_at)))) {
    return NextResponse.json({ error: "Could not delete Brew Day" }, { status: 500 });
  }
  const { error: deleteError } = await auth.serviceRole
    .from("brew_day_events")
    .delete()
    .eq("id", params.id)
    .eq("host_id", auth.user.id);
  if (deleteError) {
    console.error("Could not delete Brew Day", deleteError);
    return NextResponse.json({ error: "Could not delete Brew Day" }, { status: 500 });
  }

  const { error: notificationError } = await auth.serviceRole
    .from("community_notifications")
    .delete()
    .eq("target_id", params.id)
    .eq("type", "brew_day_invitation");
  if (notificationError) {
    console.error("Brew Day was deleted but invitation notifications could not be removed", notificationError);
    return NextResponse.json({
      deleted: true,
      warning: "Brew Day was deleted, but old invitation notifications remain.",
    });
  }
  return NextResponse.json({ deleted: true });
}
