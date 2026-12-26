export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireVisibleFeature } from "@/lib/features/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import SiteGuide from "@/app/components/SiteGuide";
import TaproomClient from "./TaproomClient";

export const metadata: Metadata = {
  title: "Taproom",
  robots: { index: false, follow: false },
};

export default async function TaproomPage() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login?redirect=%2Ftaproom");
  await requireVisibleFeature("taproom");

  return (
    <main className="min-h-screen px-4 py-12 text-white sm:px-6">
      <TaproomClient />
      <SiteGuide page="taproom" />
    </main>
  );
}
