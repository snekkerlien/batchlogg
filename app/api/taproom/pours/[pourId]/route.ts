import { NextResponse } from "next/server";
import { isUuid } from "@/lib/connect/readings";
import { undoPour } from "@/lib/taproom/pours";
import { authorizeTaproomRequest } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: { pourId: string } }) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  if (!isUuid(params.pourId)) {
    return NextResponse.json({ error: "This pour can no longer be undone" }, { status: 404 });
  }
  const result = await undoPour(access.serviceRole, access.user.id, params.pourId, false);
  if (result.status === "ok") return NextResponse.json(result);
  if (result.status === "not_found") {
    return NextResponse.json({ error: "This pour can no longer be undone" }, { status: 404 });
  }
  return NextResponse.json({ error: "Could not undo the pour" }, { status: 500 });
}
