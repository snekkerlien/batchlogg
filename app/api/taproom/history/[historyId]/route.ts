import { NextResponse } from "next/server";
import { isUuid } from "@/lib/connect/readings";
import { authorizeTaproomRequest } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: { historyId: string } }) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  if (!isUuid(params.historyId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { data, error } = await access.serviceRole
    .from("taproom_keg_history")
    .delete()
    .eq("id", params.historyId)
    .eq("user_id", access.user.id)
    .select("id");
  if (error) {
    console.error("Could not delete a keg from the history", error);
    return NextResponse.json({ error: "Could not remove the keg from the history" }, { status: 500 });
  }
  return data?.length
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}
