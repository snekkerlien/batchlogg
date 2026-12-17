import { NextRequest, NextResponse } from "next/server";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuidList(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 20 &&
    value.every((id) => typeof id === "string" && UUID_PATTERN.test(id));
}

export async function PATCH(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const role = await getMembershipRole(supabase, user);
  if (!hasPermission(role, "manage_users")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { ids?: unknown; all?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (body.all !== true && !isUuidList(body.ids)) {
    return NextResponse.json({ error: "A list of notification IDs is required" }, { status: 400 });
  }

  let query = serviceRole
    .from("admin_milestone_notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (body.all !== true && isUuidList(body.ids)) query = query.in("id", body.ids);
  const { error } = await query;
  if (error) {
    console.error("Could not mark admin milestone notifications read", error);
    return NextResponse.json({ error: "Could not update milestone notifications" }, { status: 500 });
  }
  return NextResponse.json({ updated: true });
}
