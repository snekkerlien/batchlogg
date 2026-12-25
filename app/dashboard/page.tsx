export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import DashboardClient, { type DashboardContent } from "./DashboardClient";
import { loadDashboard } from "@/lib/dashboard/loadDashboard";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export default async function DashboardPage() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?redirect=%2Fdashboard");

  // Without it, the page loads everything itself and can show what went wrong.
  const content = await loadDashboard(supabase, serviceRole, user.id)
    .then((dashboard) => ({ ...dashboard, loadedAt: Date.now() }) as DashboardContent)
    .catch((error) => {
      console.error("Could not load the dashboard with the page", error);
      return undefined;
    });

  return (
    <main data-dashboard-page className="min-h-screen px-6 py-12 text-white">
      <DashboardClient content={content} />
    </main>
  );
}
