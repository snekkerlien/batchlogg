import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import AdminBreweriesClient from "./AdminBreweriesClient";
import { requireVisibleFeature } from "@/lib/features/server";
import { AdminDenied } from "@/app/admin/AdminPage";

export const dynamic = "force-dynamic";

export default async function AdminBreweriesPage() {
  const { supabase } = supabaseServer();
  const { data: { user }, error } = await supabase.auth.getUser();
  const role = error ? "member" : await getMembershipRole(supabase, user);
  await requireVisibleFeature("business-accounts");
  await requireVisibleFeature("brewery-reviews");
  if (!hasPermission(role, "manage_users")) {
    return (
      <AdminDenied>Only administrators can manage business accounts.</AdminDenied>
    );
  }
  return <AdminBreweriesClient />;
}
