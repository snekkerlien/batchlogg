import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { isTaproomAvailableTo } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Kegs and gas cylinders a keg scale in Connect can be placed under.
export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId } = result.auth;

  try {
    if (!(await isTaproomAvailableTo(serviceRole, userId))) {
      return NextResponse.json({ available: false, containers: [] });
    }
  } catch (error) {
    console.error("Could not check Taproom access for Connect", error);
    return NextResponse.json({ error: "Could not load the taproom" }, { status: 500 });
  }

  const { data, error } = await serviceRole
    .from("taproom_containers")
    .select("id, kind, name, status, tare_weight_kg")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("Could not load Taproom containers for Connect", error);
    return NextResponse.json({ error: "Could not load the taproom" }, { status: 500 });
  }

  return NextResponse.json({
    available: true,
    containers: (data ?? []).map((container) => ({
      id: container.id,
      kind: container.kind,
      name: container.name,
      status: container.status,
      hasTare: container.tare_weight_kg !== null,
    })),
  });
}
