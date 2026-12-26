import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole } from "@/lib/auth/permissions";
import FeatureRolloutClient from "./FeatureRolloutClient";
import AdminPage, { AdminDenied } from "@/app/admin/AdminPage";

export const dynamic = "force-dynamic";

export default async function FeatureRolloutPage() {
  const { supabase } = supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const role = await getMembershipRole(supabase, user);

  if (role !== "developer") {
    return (
      <AdminDenied>This page is only available to developers.</AdminDenied>
    );
  }

  return (
    <AdminPage
      title="Feature rollout"
      subtitle="Control when these features are released to other users. Developers can access them for testing while they are disabled."
      width="max-w-4xl"
    >
      <FeatureRolloutClient />
    </AdminPage>
  );
}
