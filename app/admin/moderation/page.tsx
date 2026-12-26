import { getMembershipRole, hasPermission, type MembershipRole } from "@/lib/auth/permissions";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import MemberModerationClient from "./MemberModerationClient";
import { AdminDenied } from "@/app/admin/AdminPage";

export const dynamic = "force-dynamic";

export default async function MemberModerationPage() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  let role: MembershipRole = "member";
  if (!error && user) role = await getMembershipRole(supabase, user);

  if (!hasPermission(role, "moderate_community_members")) {
    return (
      <AdminDenied>You do not have permission to moderate community members.</AdminDenied>
    );
  }

  return <MemberModerationClient />;
}
