import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { CommunityReportsClient } from "./CommunityReportsClient";
import { AdminDenied } from "@/app/admin/AdminPage";

export const runtime = "nodejs";

export default async function CommunityReportsPage() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  const role = error ? "member" : await getMembershipRole(supabase, user);

  if (!hasPermission(role, "review_reports")) {
    return (
      <AdminDenied>You do not have permission to review community reports.</AdminDenied>
    );
  }

  return <CommunityReportsClient />;
}
