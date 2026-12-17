import { NextResponse } from "next/server";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } }
) {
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
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid milestone identifier" }, { status: 400 });
  }

  const { error } = await serviceRole
    .from("admin_milestone_goals")
    .delete()
    .eq("id", params.id);
  if (error) {
    console.error("Could not delete admin milestone", error);
    return NextResponse.json({ error: "Could not delete milestone" }, { status: 500 });
  }
  return NextResponse.json({ deleted: true });
}
