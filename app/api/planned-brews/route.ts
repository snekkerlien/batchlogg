import { NextRequest, NextResponse } from "next/server";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { FREE_MAX_PLANNED_BREWS, isCalendarDate, MAX_PLANNED_VOLUME_L } from "@/lib/brewing/plannedBrews";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PLANNED_BREWS = 100;

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

function fail(error: string, status: number, extra = {}) {
  return NextResponse.json({ error, ...extra }, { status });
}

async function getUser() {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error } = await supabase.auth.getUser();
  return { user: error ? null : user, serviceRole };
}

async function readPlan(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { id, recipeId, date, volume, vesselId } = body as Record<string, unknown>;
  const vessel = vesselId || null;
  if (
    !isCalendarDate(date) ||
    typeof volume !== "number" || !(volume > 0) || volume > MAX_PLANNED_VOLUME_L ||
    (vessel !== null && (typeof vessel !== "string" || !UUID_PATTERN.test(vessel)))
  ) return null;
  return { id, recipeId, values: { planned_date: date, volume_l: volume, kar_id: vessel as string | null } };
}

/** True, false, or null when it could not be checked. */
async function owns(serviceRole: ServiceRole, table: "recipes" | "kar", id: string, userId: string) {
  const { data, error } = await serviceRole.from(table).select("id").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) {
    console.error(`Could not verify ${table} for a planned brew`, error);
    return null;
  }
  return Boolean(data);
}

export async function POST(request: NextRequest) {
  const { user, serviceRole } = await getUser();
  if (!user) return fail("Authentication required", 401);
  const plan = await readPlan(request);
  if (!plan || typeof plan.recipeId !== "string" || !UUID_PATTERN.test(plan.recipeId)) {
    return fail("Choose a date and a volume for the brew.", 400);
  }

  const [ownsRecipe, ownsVessel, planned] = await Promise.all([
    owns(serviceRole, "recipes", plan.recipeId, user.id),
    plan.values.kar_id ? owns(serviceRole, "kar", plan.values.kar_id, user.id) : true,
    serviceRole.from("planned_brews").select("id", { count: "exact", head: true }).eq("user_id", user.id),
  ]);
  if (planned.error) console.error("Could not count planned brews", planned.error);
  if (ownsRecipe === null || ownsVessel === null || planned.error) return fail("Could not save the planned brew.", 500);
  if (!ownsRecipe) return fail("Choose one of your saved recipes", 404);
  if (!ownsVessel) return fail("Vessel not found.", 404);

  const count = planned.count ?? 0;
  if (count >= MAX_PLANNED_BREWS) return fail("You can plan up to 100 brews.", 400);
  if (count >= FREE_MAX_PLANNED_BREWS) {
    let premium: boolean;
    try {
      premium = await hasPremiumAccess(serviceRole, user.id);
    } catch (error) {
      console.error("Could not verify access for planned brews", error);
      return fail("Could not save the planned brew.", 500);
    }
    if (!premium) {
      return fail("The free plan includes one planned brew at a time.", 403, { upgradeUrl: "/premium" });
    }
  }

  const { data, error } = await serviceRole
    .from("planned_brews")
    .insert({ ...plan.values, user_id: user.id, recipe_id: plan.recipeId })
    .select("id")
    .single();
  if (error) {
    console.error("Could not save a planned brew", error);
    return fail("Could not save the planned brew.", 500);
  }
  return NextResponse.json({ id: data.id }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const { user, serviceRole } = await getUser();
  if (!user) return fail("Authentication required", 401);
  const plan = await readPlan(request);
  if (!plan || typeof plan.id !== "string" || !UUID_PATTERN.test(plan.id)) {
    return fail("Choose a date and a volume for the brew.", 400);
  }
  const ownsVessel = plan.values.kar_id ? await owns(serviceRole, "kar", plan.values.kar_id, user.id) : true;
  if (ownsVessel === null) return fail("Could not save the planned brew.", 500);
  if (!ownsVessel) return fail("Vessel not found.", 404);

  const { data, error } = await serviceRole
    .from("planned_brews")
    .update(plan.values)
    .eq("id", plan.id)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not change a planned brew", error);
    return fail("Could not save the planned brew.", 500);
  }
  return data ? NextResponse.json({ id: data.id }) : fail("Planned brew not found.", 404);
}

export async function DELETE(request: NextRequest) {
  const { user, serviceRole } = await getUser();
  if (!user) return fail("Authentication required", 401);
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID_PATTERN.test(id)) return fail("Planned brew not found.", 404);
  const { error } = await serviceRole.from("planned_brews").delete().eq("id", id).eq("user_id", user.id);
  if (error) {
    console.error("Could not delete a planned brew", error);
    return fail("Could not delete the planned brew.", 500);
  }
  return NextResponse.json({ success: true });
}
