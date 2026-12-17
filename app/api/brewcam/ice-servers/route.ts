import { NextResponse } from "next/server";
import { authenticateBrewCamViewer } from "@/lib/brewcam/auth";
import { createBrewCamIceServers } from "@/lib/brewcam/iceServers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await authenticateBrewCamViewer();
  if ("response" in auth) return auth.response;
  return NextResponse.json(await createBrewCamIceServers(), {
    headers: { "Cache-Control": "no-store" },
  });
}
