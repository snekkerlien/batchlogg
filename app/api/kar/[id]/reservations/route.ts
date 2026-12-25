import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const dynamic = "force-dynamic";

/** The brews the owner has planned in a vessel. Those it is shared with only get the dates. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const [vesselResult, shareResult] = await Promise.all([
    serviceRole.from("kar").select("user_id").eq("id", params.id).maybeSingle(),
    serviceRole.from("kar_contributors").select("kar_id").eq("kar_id", params.id).eq("user_id", user.id).maybeSingle(),
  ]);
  if (vesselResult.error || shareResult.error) {
    console.error("Could not verify vessel access for reservations", vesselResult.error ?? shareResult.error);
    return NextResponse.json({ error: "Could not verify vessel access" }, { status: 500 });
  }
  const isOwner = vesselResult.data?.user_id === user.id;
  if (!vesselResult.data || (!isOwner && !shareResult.data)) {
    return NextResponse.json({ error: "Vessel not found" }, { status: 404 });
  }

  const { data, error } = await serviceRole
    .from("planned_brews")
    .select("id, recipe_id, planned_date, volume_l, recipe:recipes(name)")
    .eq("kar_id", params.id)
    .eq("user_id", vesselResult.data.user_id)
    .order("planned_date")
    .order("created_at");
  if (error) {
    console.error("Could not load the reservations of a vessel", error);
    return NextResponse.json({ error: "Could not load the planned brews." }, { status: 500 });
  }
  return NextResponse.json({
    reservations: (data ?? []).map((plan) => ({
      id: plan.id,
      date: plan.planned_date,
      brew: isOwner
        ? {
            recipeId: plan.recipe_id,
            name: (plan.recipe as unknown as { name: string | null } | null)?.name ?? null,
            volume: Number(plan.volume_l),
          }
        : null,
    })),
  });
}
