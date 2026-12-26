import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { AdminContentClient } from "./AdminContentClient";
import { AdminDenied } from "@/app/admin/AdminPage";

export const runtime = "nodejs";

export default async function AdminContentPage() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  const role = error ? "member" : await getMembershipRole(supabase, user);
  if (
    !hasPermission(role, "manage_changelog") &&
    !hasPermission(role, "broadcast_announcements")
  ) {
    return (
      <AdminDenied>You cannot manage site updates.</AdminDenied>
    );
  }
  return <AdminContentClient />;
}
