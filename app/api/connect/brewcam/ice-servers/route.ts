import { NextResponse } from "next/server";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { createBrewCamIceServers } from "@/lib/brewcam/iceServers";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  return NextResponse.json(await createBrewCamIceServers(), {
    headers: { "Cache-Control": "no-store" },
  });
}
