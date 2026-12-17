import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { hasProAccess } from "@/lib/auth/plan";
import { isUuid } from "@/lib/connect/readings";
import { isConnectSessionExpired } from "@/lib/connect/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let hasPro: boolean;
  try {
    hasPro = await hasProAccess(serviceRole, user.id);
  } catch (error) {
    console.error("Could not verify Pro access for Connect settings", error);
    return NextResponse.json({ error: "Could not verify Pro access" }, { status: 500 });
  }

  const [sessionsResult, devicesResult] = await Promise.all([
    serviceRole
      .from("connect_sessions")
      .select("id, computer_name, created_at, last_used_at")
      .eq("user_id", user.id)
      .is("revoked_at", null)
      .order("last_used_at", { ascending: false })
      .limit(50),
    serviceRole
      .from("connect_devices")
      .select("id, name, kind, transport, last_seen_at")
      .eq("user_id", user.id)
      .order("last_seen_at", { ascending: false })
      .limit(100),
  ]);
  if (sessionsResult.error || devicesResult.error) {
    console.error(
      "Could not load Batchlogg Connect settings",
      sessionsResult.error ?? devicesResult.error
    );
    return NextResponse.json({ error: "Could not load Batchlogg Connect" }, { status: 500 });
  }

  return NextResponse.json({
    hasPro,
    computers: (sessionsResult.data ?? []).filter(
      (session) => !isConnectSessionExpired(session.last_used_at)
    ),
    devices: devicesResult.data ?? [],
  });
}

export async function DELETE(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const sessionId =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>).sessionId : null;
  if (!isUuid(sessionId)) {
    return NextResponse.json({ error: "A valid computer ID is required" }, { status: 400 });
  }

  const { data, error } = await serviceRole
    .from("connect_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", sessionId)
    .eq("user_id", user.id)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not sign out Connect computer", error);
    return NextResponse.json({ error: "Could not sign out this computer" }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Computer not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
