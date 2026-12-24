import { NextResponse } from "next/server";
import { premiumGateResponse } from "@/lib/auth/plan";
import { authorizeTaproomRequest } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const denied = await premiumGateResponse(access.serviceRole, access.user.id);
  if (denied) return denied;
  const { data, error } = await access.serviceRole
    .from("taproom_keg_history")
    .select("id, batch_id, keg_name, beer_name, abv, volume_l, pours, filled_at, tapped_at, emptied_at")
    .eq("user_id", access.user.id)
    .order("emptied_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("Could not load the keg history", error);
    return NextResponse.json({ error: "Could not load the keg history" }, { status: 500 });
  }
  return NextResponse.json({ kegs: data ?? [] });
}
