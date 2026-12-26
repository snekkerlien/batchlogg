import { NextRequest, NextResponse } from "next/server";
import { settleBrewDayStock } from "@/lib/brewDayStock";
import { hasPremiumAccess } from "@/lib/auth/plan";
import {
  brewDayRecipeSnapshot,
  FREE_MAX_BREW_DAY_INVITEES,
  MAX_BREW_DAY_INVITEES,
  parseBrewDayStart,
  validInviteeIds,
} from "@/lib/brewDays";
import { loadFriendIds, notifyInvitees } from "@/lib/brewDayInvitations";
import { parseBatchVolume, scaleRecipe } from "@/lib/recipes/scaleRecipe";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_EVENTS = 100;

async function getAuthenticatedUser() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }
  return { user, serviceRole };
}

export async function GET() {
  const access = await getAuthenticatedUser();
  if ("response" in access) return access.response;

  const { data: participation, error: participationError } = await access.serviceRole
    .from("brew_day_participants")
    .select("event_id, status")
    .eq("user_id", access.user.id)
    .neq("status", "declined");
  if (participationError) {
    console.error("Could not load Brew Day invitations", participationError);
    return NextResponse.json({ error: "Could not load Brew Days" }, { status: 500 });
  }

  let hasPremium: boolean;
  try {
    hasPremium = await hasPremiumAccess(access.serviceRole, access.user.id);
  } catch (premiumError) {
    console.error("Could not verify Brew Day hosting access", premiumError);
    return NextResponse.json({ error: "Could not verify Premium access" }, { status: 500 });
  }

  const eventIds = [...new Set((participation ?? []).map((row) => row.event_id))];
  const { data: hostedEvents, error: hostedError } = await access.serviceRole
    .from("brew_day_events")
    .select("id")
    .eq("host_id", access.user.id);
  if (hostedError) {
    console.error("Could not load hosted Brew Days", hostedError);
    return NextResponse.json({ error: "Could not load Brew Days" }, { status: 500 });
  }

  const ids = [...new Set([
    ...eventIds,
    ...(hostedEvents ?? []).map((event) => event.id),
  ])];
  // The day before is included, since the date depends on the time zone.
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const [{ data: ownedBatches, error: batchesError }, { data: planRows, error: plansError }] = await Promise.all([
    access.serviceRole
      .from("batches")
      .select("id, name, status")
      .eq("user_id", access.user.id)
      .order("startdato", { ascending: false })
      .limit(MAX_EVENTS),
    access.serviceRole
      .from("planned_brews")
      .select("id, recipe_id, planned_date, volume_l")
      .eq("user_id", access.user.id)
      .gte("planned_date", yesterday)
      .order("planned_date")
      .limit(MAX_EVENTS),
  ]);
  // Only a suggestion, so the page works without it.
  if (plansError) console.error("Could not load planned brews for Brew Days", plansError);
  const plans = planRows ?? [];
  if (batchesError) {
    console.error("Could not load batches for Brew Days", batchesError);
    return NextResponse.json({ error: "Could not load Brew Days" }, { status: 500 });
  }
  if (!ids.length) {
    return NextResponse.json({ events: [], batches: ownedBatches ?? [], plans, hasPremium });
  }

  const { data: events, error: eventsError } = await access.serviceRole
    .from("brew_day_events")
    .select("id, host_id, title, starts_at, ends_at, recipe_id, recipe_snapshot, batch_id, created_at")
    .in("id", ids)
    .order("starts_at", { ascending: true })
    .limit(MAX_EVENTS);
  if (eventsError) {
    console.error("Could not load Brew Days", eventsError);
    return NextResponse.json({ error: "Could not load Brew Days" }, { status: 500 });
  }

  const hostIds = [...new Set((events ?? []).map((event) => event.host_id))];
  const linkedBatchIds = [...new Set(
    (events ?? [])
      .map((event) => event.batch_id)
      .filter((batchId): batchId is string => Boolean(batchId))
  )];
  const [
    { data: profiles, error: profilesError },
    { data: participants, error: participantsError },
    { data: linkedBatches, error: linkedBatchesError },
  ] =
    await Promise.all([
      hostIds.length
        ? access.serviceRole.from("profiles").select("id, username").in("id", hostIds)
        : { data: [], error: null },
      access.serviceRole
        .from("brew_day_participants")
        .select("event_id, user_id, status")
        .in("event_id", (events ?? []).map((event) => event.id)),
      linkedBatchIds.length
        ? access.serviceRole.from("batches").select("id, name").in("id", linkedBatchIds)
        : { data: [], error: null },
    ]);
  if (profilesError || participantsError || linkedBatchesError) {
    console.error(
      "Could not load Brew Day list details",
      profilesError || participantsError || linkedBatchesError
    );
    return NextResponse.json({ error: "Could not load Brew Days" }, { status: 500 });
  }

  const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
  const batchNames = new Map((linkedBatches ?? []).map((batch) => [batch.id, batch.name]));
  const myStatuses = new Map((participation ?? []).map((row) => [row.event_id, row.status]));
  const participantCounts = new Map<string, number>();
  for (const participant of participants ?? []) {
    if (participant.status !== "declined") {
      participantCounts.set(
        participant.event_id,
        (participantCounts.get(participant.event_id) ?? 0) + 1
      );
    }
  }

  return NextResponse.json({
    hasPremium,
    batches: ownedBatches ?? [],
    plans,
    events: (events ?? []).map((event) => ({
      ...event,
      host_name: usernames.get(event.host_id) ?? "Member",
      batch_name: event.batch_id ? batchNames.get(event.batch_id) ?? null : null,
      my_status: event.host_id === access.user.id
        ? "host"
        : myStatuses.get(event.id) ?? "invited",
      participant_count: participantCounts.get(event.id) ?? 0,
    })),
  });
}

export async function POST(request: NextRequest) {
  const access = await getAuthenticatedUser();
  if ("response" in access) return access.response;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const recipeId = body.recipeId;
  const rawBatchId = body.batchId;
  const batchId = typeof rawBatchId === "string" && rawBatchId ? rawBatchId : null;
  const startsAt = parseBrewDayStart(body.startsAt);
  const inviteeIds = validInviteeIds(body.inviteeIds, access.user.id);
  const volume = body.volume === undefined || body.volume === null ? null : parseBatchVolume(body.volume);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (
    typeof recipeId !== "string" ||
    !UUID_PATTERN.test(recipeId) ||
    (rawBatchId !== undefined &&
      rawBatchId !== null &&
      (typeof rawBatchId !== "string" || (rawBatchId !== "" && !UUID_PATTERN.test(rawBatchId)))) ||
    !startsAt ||
    (volume === null && body.volume !== undefined && body.volume !== null) ||
    !inviteeIds ||
    inviteeIds.length > MAX_BREW_DAY_INVITEES ||
    title.length > 120
  ) {
    return NextResponse.json(
      { error: "Choose a recipe, set a valid start time, and select up to 20 friends." },
      { status: 400 }
    );
  }

  // Everyone can host. The free plan includes one Brew Day at a time, with a few friends.
  let hasPremium: boolean;
  try {
    hasPremium = await hasPremiumAccess(access.serviceRole, access.user.id);
  } catch (premiumError) {
    console.error("Could not verify Brew Day hosting access", premiumError);
    return NextResponse.json({ error: "Could not verify Premium access" }, { status: 500 });
  }
  if (!hasPremium) {
    if (inviteeIds.length > FREE_MAX_BREW_DAY_INVITEES) {
      return NextResponse.json(
        { error: "The free plan includes up to 3 friends per Brew Day.", upgradeUrl: "/premium" },
        { status: 403 }
      );
    }
    const { count, error: openError } = await access.serviceRole
      .from("brew_day_events")
      .select("id", { count: "exact", head: true })
      .eq("host_id", access.user.id)
      .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`);
    if (openError) {
      console.error("Could not check open Brew Days", openError);
      return NextResponse.json({ error: "Could not create Brew Day" }, { status: 500 });
    }
    if ((count ?? 0) > 0) {
      return NextResponse.json(
        { error: "The free plan includes one Brew Day at a time. End or delete yours first.", upgradeUrl: "/premium" },
        { status: 403 }
      );
    }
  }

  const { data: recipe, error: recipeError } = await access.serviceRole
    .from("recipes")
    .select("*")
    .eq("id", recipeId)
    .eq("user_id", access.user.id)
    .maybeSingle();
  if (recipeError) {
    console.error("Could not load the recipe for a Brew Day", recipeError);
    return NextResponse.json({ error: "Could not verify the selected recipe" }, { status: 500 });
  }
  if (!recipe) {
    return NextResponse.json({ error: "Choose one of your saved recipes" }, { status: 400 });
  }
  if (batchId) {
    const { data: batch, error: batchError } = await access.serviceRole
      .from("batches")
      .select("id")
      .eq("id", batchId)
      .eq("user_id", access.user.id)
      .maybeSingle();
    if (batchError) {
      console.error("Could not verify the selected batch", batchError);
      return NextResponse.json({ error: "Could not verify the selected batch" }, { status: 500 });
    }
    if (!batch) {
      return NextResponse.json({ error: "Choose one of your own batches" }, { status: 400 });
    }
  }

  if (inviteeIds.length) {
    let friendIds: Set<string>;
    try {
      friendIds = await loadFriendIds(access.serviceRole, access.user.id);
    } catch (friendsError) {
      console.error("Could not verify Brew Day invitees", friendsError);
      return NextResponse.json({ error: "Could not verify invited friends" }, { status: 500 });
    }
    if (inviteeIds.some((id) => !friendIds.has(id))) {
      return NextResponse.json({ error: "Only existing friends can be invited" }, { status: 400 });
    }
  }

  const recipeSnapshot = brewDayRecipeSnapshot(volume ? scaleRecipe(recipe, volume) : recipe);
  const eventTitle = title || `${recipe.name} Brew Day`;
  const { data: event, error: createError } = await access.serviceRole
    .from("brew_day_events")
    .insert({
      host_id: access.user.id,
      recipe_id: recipe.id,
      recipe_snapshot: recipeSnapshot,
      batch_id: batchId,
      title: eventTitle.slice(0, 120),
      starts_at: startsAt,
      ends_at: null,
    })
    .select("id")
    .single();
  if (createError) {
    console.error("Could not create Brew Day", createError);
    return NextResponse.json({ error: "Could not create Brew Day" }, { status: 500 });
  }

  // A batch that is already registered has its ingredients.
  if (batchId) await settleBrewDayStock(access.serviceRole, event.id, false);

  const participants = [
    {
      event_id: event.id,
      user_id: access.user.id,
      invited_by: access.user.id,
      status: "host",
    },
    ...inviteeIds.map((userId) => ({
      event_id: event.id,
      user_id: userId,
      invited_by: access.user.id,
      status: "invited",
    })),
  ];
  const { error: participantError } = await access.serviceRole
    .from("brew_day_participants")
    .insert(participants);
  if (participantError) {
    console.error("Could not save Brew Day participants", participantError);
    const { error: cleanupError } = await access.serviceRole
      .from("brew_day_events")
      .delete()
      .eq("id", event.id)
      .eq("host_id", access.user.id);
    if (cleanupError) console.error("Could not clean up incomplete Brew Day", cleanupError);
    return NextResponse.json({ error: "Could not save Brew Day invitations" }, { status: 500 });
  }

  const notificationWarning = !(await notifyInvitees(access.serviceRole, event.id, access.user.id, inviteeIds));

  return NextResponse.json(
    { id: event.id, notificationWarning },
    { status: 201 }
  );
}
