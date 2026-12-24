import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { coldCrashPlanError, parseColdCrash, type ColdCrashPlan } from "@/lib/brewing/coldCrash";
import { addDays, isCalendarDate, parseDryHops } from "@/lib/brewing/dryHopSchedule";
import { ACTIVE_BATCH_STATUSES } from "@/lib/connect/batches";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// { plan: { startDate, days, temperature } } plans the cold crash. A null startDate follows the dry hops.
// { plan: null } removes it.
// { doneDate } marks it done on that day, or not done when null.
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid batch ID" }, { status: 400 });
  }
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const input = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const { doneDate } = input;
  let plan: ColdCrashPlan | null = null;
  if ("plan" in input) {
    if (input.plan !== null) {
      if (typeof input.plan !== "object") {
        return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
      }
      const { startDate, days, temperature } = input.plan as Record<string, unknown>;
      const planError = coldCrashPlanError({ startDate, days, temperature });
      if (planError) return NextResponse.json({ error: planError }, { status: 400 });
      plan = { startDate, days, temperature, doneDate: null } as ColdCrashPlan;
    }
  } else if (doneDate !== null) {
    // The user's own date can be a day ahead of UTC.
    const tomorrow = addDays(new Date().toISOString().slice(0, 10), 1);
    if (!isCalendarDate(doneDate) || doneDate > tomorrow) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
  }

  const access = await getAccessibleBatches(serviceRole, user.id, [params.id]);
  if ("error" in access) {
    return access.status === 500
      ? NextResponse.json({ error: "Could not save the cold crash" }, { status: 500 })
      : NextResponse.json({ error: "Batch not found" }, { status: 404 });
  }

  const { data: batch, error: batchError } = await serviceRole
    .from("batches")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();
  if (batchError) {
    console.error("Could not load batch for the cold crash", batchError);
    return NextResponse.json({ error: "Could not save the cold crash" }, { status: 500 });
  }
  if (!batch) return NextResponse.json({ error: "Batch not found" }, { status: 404 });

  const removes = "plan" in input && plan === null;
  if (!removes && !ACTIVE_BATCH_STATUSES.includes(batch.status)) {
    return NextResponse.json(
      { error: "A cold crash can only be planned for an active batch." },
      { status: 409 }
    );
  }
  if (plan) {
    if (plan.startDate === null && parseDryHops(batch.type, batch.dry_hops).length === 0) {
      return NextResponse.json({ error: "Choose a valid start date." }, { status: 400 });
    }
    if (plan.startDate && batch.startdato && plan.startDate < String(batch.startdato).slice(0, 10)) {
      return NextResponse.json(
        { error: "The cold crash cannot start before the batch." },
        { status: 400 }
      );
    }
  } else if (!removes) {
    const saved = parseColdCrash(batch.cold_crash);
    if (!saved) {
      return NextResponse.json({ error: "No cold crash is planned for this batch." }, { status: 409 });
    }
    plan = { ...saved, doneDate: doneDate as string | null };
  }

  const changes = { cold_crash: plan };
  const { error } = await serviceRole.from("batches").update(changes).eq("id", params.id);
  if (error) {
    console.error("Could not save the cold crash", error);
    return ["42703", "PGRST204"].includes(error.code ?? "")
      ? NextResponse.json(
          { error: "Apply the cold crash database migration to plan a cold crash." },
          { status: 503 }
        )
      : NextResponse.json({ error: "Could not save the cold crash" }, { status: 500 });
  }
  return NextResponse.json(changes);
}
