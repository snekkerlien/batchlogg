import { NextRequest, NextResponse } from "next/server";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { loadFriendIds, notifyInvitees } from "@/lib/brewDayInvitations";
import { FREE_MAX_BREW_DAY_INVITEES, MAX_BREW_DAY_INVITEES, validInviteeIds } from "@/lib/brewDays";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type RouteContext = { params: { id: string } };

const fail = (error: string, status: number, extra = {}) =>
  NextResponse.json({ error, ...extra }, { status });

// The host can invite friends before, during and after the Brew Day.
async function loadHost(eventId: string) {
  if (!UUID_PATTERN.test(eventId)) return { response: fail("Invalid Brew Day ID", 400) };
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: fail("Authentication required", 401) };

  const { data: event, error } = await serviceRole
    .from("brew_day_events")
    .select("id")
    .eq("id", eventId)
    .eq("host_id", user.id)
    .maybeSingle();
  if (error) {
    console.error("Could not verify Brew Day ownership", error);
    return { response: fail("Could not verify Brew Day ownership", 500) };
  }
  if (!event) return { response: fail("Brew Day not found", 404) };

  try {
    const [{ data: participants, error: participantsError }, friendIds, premium] = await Promise.all([
      serviceRole.from("brew_day_participants").select("user_id, status").eq("event_id", eventId),
      loadFriendIds(serviceRole, user.id),
      hasPremiumAccess(serviceRole, user.id),
    ]);
    if (participantsError) throw new Error(participantsError.message);
    // Someone who said no can be asked again, and doesn't take up a place.
    const invited = new Set((participants ?? [])
      .filter((participant) => participant.status !== "declined" && participant.status !== "host")
      .map((participant) => participant.user_id as string));
    return {
      user, serviceRole, friendIds, invited, premium,
      max: premium ? MAX_BREW_DAY_INVITEES : FREE_MAX_BREW_DAY_INVITEES,
    };
  } catch (loadError) {
    console.error("Could not load who can be invited to a Brew Day", loadError);
    return { response: fail("Could not verify invited friends", 500) };
  }
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const host = await loadHost(params.id);
  if ("response" in host) return host.response;

  const ids = [...host.friendIds].filter((id) => !host.invited.has(id));
  const { data: friends, error } = ids.length
    ? await host.serviceRole.from("profiles").select("id, username").in("id", ids).order("username")
    : { data: [], error: null };
  if (error) {
    console.error("Could not load friends to invite", error);
    return fail("Could not verify invited friends", 500);
  }
  return NextResponse.json(
    { friends: friends ?? [], placesLeft: Math.max(0, host.max - host.invited.size), hasPremium: host.premium },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request body", 400);
  }
  const host = await loadHost(params.id);
  if ("response" in host) return host.response;

  const chosen = validInviteeIds((body as { inviteeIds?: unknown } | null)?.inviteeIds, host.user.id);
  if (!chosen?.length) return fail("Choose at least one friend to invite.", 400);
  if (chosen.some((id) => !host.friendIds.has(id))) return fail("Only existing friends can be invited", 400);

  const inviteeIds = chosen.filter((id) => !host.invited.has(id));
  if (host.invited.size + inviteeIds.length > host.max) {
    return host.premium
      ? fail("You can invite up to 20 friends to a Brew Day.", 400)
      : fail("The free plan includes up to 3 friends per Brew Day.", 403, { upgradeUrl: "/premium" });
  }
  if (!inviteeIds.length) return NextResponse.json({ invited: 0, notificationWarning: false });

  const { error } = await host.serviceRole.from("brew_day_participants").upsert(
    inviteeIds.map((userId) => ({
      event_id: params.id,
      user_id: userId,
      invited_by: host.user.id,
      status: "invited",
    })),
    { onConflict: "event_id,user_id" }
  );
  if (error) {
    console.error("Could not save Brew Day invitations", error);
    return fail("Could not save Brew Day invitations", 500);
  }
  const notified = await notifyInvitees(host.serviceRole, params.id, host.user.id, inviteeIds);
  return NextResponse.json({ invited: inviteeIds.length, notificationWarning: !notified });
}
