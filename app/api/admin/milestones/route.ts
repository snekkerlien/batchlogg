import { NextRequest, NextResponse } from "next/server";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import {
  getAdminMilestoneMetricValues,
  isAdminMilestoneMetricKey,
} from "@/lib/admin/milestones";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  const role = await getMembershipRole(supabase, user);
  if (!hasPermission(role, "manage_users")) {
    return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user, serviceRole };
}

export async function GET() {
  const access = await requireAdmin();
  if ("response" in access) return access.response;

  try {
    const [
      metrics,
      { data: goals, error: goalsError },
      { data: notifications, error: notificationsError },
      { count: unreadCount, error: unreadError },
    ] =
      await Promise.all([
        getAdminMilestoneMetricValues(access.serviceRole),
        access.serviceRole
          .from("admin_milestone_goals")
          .select("id, title, metric_key, target_value, fulfilled_value, fulfilled_at, created_at")
          .order("created_at", { ascending: false }),
        access.serviceRole
          .from("admin_milestone_notifications")
          .select("id, goal_id, goal_title, metric_key, target_value, fulfilled_value, created_at, read_at")
          .order("created_at", { ascending: false })
          .limit(20),
        access.serviceRole
          .from("admin_milestone_notifications")
          .select("id", { count: "exact", head: true })
          .is("read_at", null),
      ]);
    if (goalsError || notificationsError || unreadError) {
      console.error(
        "Could not load admin milestone data",
        goalsError || notificationsError || unreadError
      );
      return NextResponse.json({ error: "Could not load milestone data" }, { status: 500 });
    }

    return NextResponse.json({
      metrics,
      goals: goals ?? [],
      notifications: notifications ?? [],
      unreadCount: unreadCount ?? 0,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load admin milestone data", error);
    return NextResponse.json({ error: "Could not load milestone data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const access = await requireAdmin();
  if ("response" in access) return access.response;

  let body: { title?: unknown; metricKey?: unknown; targetValue?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (
    typeof body.title !== "string" ||
    !body.title.trim() ||
    body.title.trim().length > 120 ||
    !isAdminMilestoneMetricKey(body.metricKey) ||
    typeof body.targetValue !== "number" ||
    !Number.isFinite(body.targetValue) ||
    body.targetValue <= 0
  ) {
    return NextResponse.json({ error: "Enter a title, metric, and positive target" }, { status: 400 });
  }

  const { data: goal, error } = await access.serviceRole
    .from("admin_milestone_goals")
    .insert({
      title: body.title.trim(),
      metric_key: body.metricKey,
      target_value: body.targetValue,
      created_by: access.user.id,
    })
    .select("id, title, metric_key, target_value, fulfilled_value, fulfilled_at, created_at")
    .single();
  if (error) {
    console.error("Could not create admin milestone", error);
    return NextResponse.json({ error: "Could not create milestone" }, { status: 500 });
  }
  return NextResponse.json({ goal }, { status: 201 });
}
