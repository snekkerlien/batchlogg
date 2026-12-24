import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { isTaproomAvailableTo } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Which keg or gas cylinder stands on each keg scale. It is chosen in the Taproom. The full list of
// containers is for Connect 0.1.4 and older, where the choice is made on the PC.
export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId } = result.auth;

  try {
    if (!(await isTaproomAvailableTo(serviceRole, userId))) {
      return NextResponse.json({ available: false, containers: [], scales: [] });
    }
  } catch (error) {
    console.error("Could not check Taproom access for Connect", error);
    return NextResponse.json({ error: "Could not load the taproom" }, { status: 500 });
  }

  const [{ data, error }, { data: scales, error: scalesError }] = await Promise.all([
    serviceRole
      .from("taproom_containers")
      .select("id, kind, name, status, tare_weight_kg")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    serviceRole
      .from("taproom_scales")
      .select("external_id, container_id")
      .eq("user_id", userId)
      .not("container_id", "is", null),
  ]);
  if (error || scalesError) {
    console.error("Could not load the Taproom for Connect", error ?? scalesError);
    return NextResponse.json({ error: "Could not load the taproom" }, { status: 500 });
  }

  const byId = new Map((data ?? []).map((container) => [container.id, container]));
  return NextResponse.json({
    available: true,
    scales: (scales ?? []).flatMap((scale) => {
      const container = byId.get(scale.container_id);
      return container
        ? [{
            externalId: scale.external_id,
            containerName: container.name,
            hasTare: container.tare_weight_kg !== null,
          }]
        : [];
    }),
    containers: (data ?? []).map((container) => ({
      id: container.id,
      kind: container.kind,
      name: container.name,
      status: container.status,
      hasTare: container.tare_weight_kg !== null,
    })),
  });
}
