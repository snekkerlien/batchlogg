import { NextRequest, NextResponse } from "next/server";
import { isBrewDayLive } from "@/lib/brewDays";
import { loadBrewDayRecipe } from "@/lib/brewDayRecipe";
import { getBrewDayQuest, parseTimerStart, questItemIds } from "@/lib/brewing/brewDayChecklist";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type RouteContext = { params: { id: string } };

export async function POST(request: NextRequest, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid Brew Day ID" }, { status: 400 });
  }
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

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

  const { data: event, error: eventError } = await serviceRole
    .from("brew_day_events")
    .select("id, host_id, recipe_id, starts_at, ends_at, recipe_snapshot")
    .eq("id", params.id)
    .maybeSingle();
  if (eventError) {
    console.error("Could not load Brew Day session access", eventError);
    return NextResponse.json({ error: "Could not verify event access" }, { status: 500 });
  }
  if (!event) return NextResponse.json({ error: "Brew Day not found" }, { status: 404 });

  const { data: participant, error: participantError } = await serviceRole
    .from("brew_day_participants")
    .select("status")
    .eq("event_id", params.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (participantError) {
    console.error("Could not verify Brew Day session participant", participantError);
    return NextResponse.json({ error: "Could not verify event access" }, { status: 500 });
  }
  if (!participant || (participant.status !== "host" && participant.status !== "accepted")) {
    return NextResponse.json({ error: "Brew Day not found" }, { status: 404 });
  }
  if (!isBrewDayLive(event.starts_at, event.ends_at)) {
    return NextResponse.json(
      { error: "The shared workspace is open from the start of the Brew Day until the host ends it." },
      { status: 409 }
    );
  }

  const quest = getBrewDayQuest(await loadBrewDayRecipe(serviceRole, event));
  const action = body.action;

  if (action === "complete_step" || action === "undo_step") {
    const stepId = body.stepId;
    if (typeof stepId !== "string" || !questItemIds(quest).includes(stepId)) {
      return NextResponse.json({ error: "Choose a valid Brew Day step" }, { status: 400 });
    }

    if (action === "complete_step") {
      const { data: inserted, error } = await serviceRole
        .from("brew_day_step_progress")
        .upsert(
          { event_id: params.id, step_id: stepId, completed_by: user.id },
          { onConflict: "event_id,step_id", ignoreDuplicates: true }
        )
        .select("step_id");
      if (error) {
        console.error("Could not complete Brew Day step", error);
        return NextResponse.json({ error: "Could not update Brew Day step" }, { status: 500 });
      }
      if (inserted?.length) {
        const { error: activityError } = await serviceRole.from("brew_day_activity").insert({
          event_id: params.id,
          actor_id: user.id,
          activity_type: "step",
          content: stepId,
        });
        if (activityError) console.error("Could not log completed Brew Day step", activityError);
      }
      return NextResponse.json({ completed: true });
    }

    const { error } = await serviceRole
      .from("brew_day_step_progress")
      .delete()
      .eq("event_id", params.id)
      .eq("step_id", stepId);
    if (error) {
      console.error("Could not undo Brew Day step", error);
      return NextResponse.json({ error: "Could not update Brew Day step" }, { status: 500 });
    }
    const { error: activityError } = await serviceRole
      .from("brew_day_activity")
      .delete()
      .eq("event_id", params.id)
      .eq("activity_type", "step")
      .eq("content", stepId);
    if (activityError) console.error("Could not remove undone Brew Day step from the feed", activityError);
    return NextResponse.json({ completed: false });
  }

  if (action === "start_timer") {
    const timer = parseTimerStart(quest, body.timerId, body.minutes);
    if (!timer) {
      return NextResponse.json({ error: "Choose a timer between 1 and 480 minutes" }, { status: 400 });
    }
    const startedAt = new Date();
    const endsAt = new Date(startedAt.getTime() + timer.minutes * 60_000);
    const { error } = await serviceRole
      .from("brew_day_events")
      .update({
        timer_step_id: timer.timerId,
        timer_started_at: startedAt.toISOString(),
        timer_ends_at: endsAt.toISOString(),
        timer_started_by: user.id,
      })
      .eq("id", params.id);
    if (error) {
      console.error("Could not start Brew Day timer", error);
      return NextResponse.json({ error: "Could not start the shared timer" }, { status: 500 });
    }
    const { error: activityError } = await serviceRole.from("brew_day_activity").insert({
      event_id: params.id,
      actor_id: user.id,
      activity_type: "timer",
      content: `${timer.timerId}:${timer.minutes}`,
    });
    if (activityError) console.error("Could not log Brew Day timer", activityError);
    return NextResponse.json({ endsAt: endsAt.toISOString() });
  }

  if (action === "stop_timer") {
    const { error } = await serviceRole
      .from("brew_day_events")
      .update({
        timer_step_id: null,
        timer_started_at: null,
        timer_ends_at: null,
        timer_started_by: null,
      })
      .eq("id", params.id);
    if (error) {
      console.error("Could not stop Brew Day timer", error);
      return NextResponse.json({ error: "Could not stop the shared timer" }, { status: 500 });
    }
    return NextResponse.json({ stopped: true });
  }

  return NextResponse.json({ error: "Unknown Brew Day action" }, { status: 400 });
}
