import { NextResponse } from "next/server";
import { isUuid } from "@/lib/connect/readings";
import { parseGlassSize, pourFromKeg } from "@/lib/taproom/pours";
import { authorizeTaproomRequest } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const body = await request.json().catch(() => null);
  const amount = parseGlassSize(body?.amount);
  if (amount === null) return NextResponse.json({ error: "Choose a valid glass size" }, { status: 400 });
  if (!isUuid(params.id)) return NextResponse.json({ error: "Keg or cylinder not found" }, { status: 404 });

  const result = await pourFromKeg(access.serviceRole, access.user.id, params.id, amount, false);
  if (result.status === "ok") return NextResponse.json(result, { status: 201 });
  if (result.status === "empty") return NextResponse.json({ error: "This keg is empty" }, { status: 409 });
  if (result.status === "not_found") {
    return NextResponse.json({ error: "This keg is no longer on tap" }, { status: 404 });
  }
  return NextResponse.json({ error: "Could not save the pour" }, { status: 500 });
}
