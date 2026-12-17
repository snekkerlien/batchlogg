import { NextRequest, NextResponse } from "next/server";
import { HandoffError, importBrewDayToBatch, shareVesselWithCrew } from "@/lib/brewDayHandoff";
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

  let action: unknown;
  try {
    const body: unknown = await request.json();
    action = body && typeof body === "object" ? (body as { action?: unknown }).action : undefined;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (action !== "import" && action !== "share_vessel") {
    return NextResponse.json({ error: "Choose a valid Brew Day action" }, { status: 400 });
  }

  const { data: event, error: eventError } = await serviceRole
    .from("brew_day_events")
    .select("id, host_id, title, starts_at, ends_at, batch_id")
    .eq("id", params.id)
    .eq("host_id", user.id)
    .maybeSingle();
  if (eventError) {
    console.error("Could not load Brew Day for handoff", eventError);
    return NextResponse.json({ error: "Could not load Brew Day" }, { status: 500 });
  }
  if (!event) return NextResponse.json({ error: "Brew Day not found" }, { status: 404 });

  try {
    if (action === "import") {
      return NextResponse.json(await importBrewDayToBatch(serviceRole, event));
    }
    return NextResponse.json(await shareVesselWithCrew(serviceRole, event));
  } catch (error) {
    if (error instanceof HandoffError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error(`Could not run Brew Day ${action}`, error);
    return NextResponse.json(
      {
        error: action === "import"
          ? "Could not import the Brew Day to the batch"
          : "Could not share the vessel with the crew",
      },
      { status: 500 }
    );
  }
}
