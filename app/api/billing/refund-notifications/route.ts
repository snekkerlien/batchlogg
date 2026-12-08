import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const [{ data: notifications, error }, { count, error: countError }] = await Promise.all([
    serviceRole.from("refund_status_notifications")
      .select("id, status, created_at, read_at")
      .eq("recipient_id", user.id)
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(20),
    serviceRole.from("refund_status_notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", user.id)
      .is("dismissed_at", null)
      .is("read_at", null),
  ]);
  if (error || countError) {
    console.error("Could not load refund notifications", error || countError);
    return NextResponse.json({ error: "Could not load refund notifications" }, { status: 500 });
  }
  return NextResponse.json({ notifications: notifications ?? [], unreadCount: count ?? 0 });
}

export async function PATCH(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  let body: { ids?: unknown; all?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (
    body.all !== true &&
    (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 20 ||
      body.ids.some((id) => typeof id !== "string" || !UUID_PATTERN.test(id)))
  ) {
    return NextResponse.json({ error: "A list of notification IDs is required" }, { status: 400 });
  }
  let update = serviceRole.from("refund_status_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", user.id)
    .is("read_at", null)
    .is("dismissed_at", null);
  if (body.all !== true && Array.isArray(body.ids)) update = update.in("id", body.ids);
  const { error } = await update;
  if (error) {
    console.error("Could not mark refund notifications read", error);
    return NextResponse.json({ error: "Could not update refund notifications" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}

export async function DELETE() {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { error } = await serviceRole.from("refund_status_notifications")
    .update({ dismissed_at: new Date().toISOString() })
    .eq("recipient_id", user.id)
    .is("dismissed_at", null);
  if (error) {
    console.error("Could not clear refund notifications", error);
    return NextResponse.json({ error: "Could not clear refund notifications" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
