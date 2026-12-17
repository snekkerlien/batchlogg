import { NextResponse } from "next/server";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import {
  getAdminMilestoneMetricValues,
  isAdminMilestoneMetricKey,
} from "@/lib/admin/milestones";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const role = await getMembershipRole(supabase, user);
  if (!hasPermission(role, "manage_users")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const [metrics, { data: goals, error }] = await Promise.all([
      getAdminMilestoneMetricValues(serviceRole),
      serviceRole
        .from("admin_milestone_goals")
        .select("id, metric_key, target_value")
        .is("fulfilled_at", null),
    ]);
    if (error) {
      console.error("Could not load goals for milestone evaluation", error);
      return NextResponse.json({ error: "Could not evaluate milestones" }, { status: 500 });
    }

    const fulfilledAt = new Date().toISOString();
    for (const goal of goals ?? []) {
      const metricKey = goal.metric_key;
      if (!isAdminMilestoneMetricKey(metricKey)) {
        console.error("Admin milestone has an unsupported metric key", goal.metric_key);
        return NextResponse.json({ error: "Could not evaluate milestones" }, { status: 500 });
      }
      const currentValue = metrics[metricKey];
      if (currentValue < Number(goal.target_value)) {
        continue;
      }

      const { error: updateError } = await serviceRole
        .from("admin_milestone_goals")
        .update({
          fulfilled_value: currentValue,
          fulfilled_at: fulfilledAt,
        })
        .eq("id", goal.id)
        .is("fulfilled_at", null);
      if (updateError) {
        console.error("Could not record fulfilled admin milestone", updateError);
        return NextResponse.json({ error: "Could not evaluate milestones" }, { status: 500 });
      }
    }
    return NextResponse.json({ evaluated: true });
  } catch (error) {
    console.error("Could not evaluate admin milestones", error);
    return NextResponse.json({ error: "Could not evaluate milestones" }, { status: 500 });
  }
}
