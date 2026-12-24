import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { authenticateConnectRequest } from "@/lib/connect/auth";
import { listActiveBatches } from "@/lib/connect/batches";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;
  const { userId } = result.auth;

  const batches = await listActiveBatches(serviceRole, userId);
  if (!batches) return NextResponse.json({ error: "Could not load batches" }, { status: 500 });
  return NextResponse.json({ batches });
}
