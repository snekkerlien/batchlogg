import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { AdminAnalyticsClient } from "./AdminAnalyticsClient";
import { AdminDenied } from "@/app/admin/AdminPage";

export const runtime = "nodejs";

export default async function AdminAnalyticsPage() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  const role = error ? "member" : await getMembershipRole(supabase, user);
  if (!hasPermission(role, "view_analytics")) {
    return (
      <AdminDenied>You cannot view community analytics.</AdminDenied>
    );
  }
  return <AdminAnalyticsClient />;
}
