import type { Metadata } from "next";
import { redirect } from "next/navigation";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import BrewDayRoom from "./BrewDayRoom";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Brew Day Workspace",
  robots: { index: false, follow: false },
};

export default async function BrewDayPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { notificationWarning?: string; batch_started?: string };
}) {
  const { supabase } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/auth/login?redirect=${encodeURIComponent(`/brew-days/${params.id}`)}`);
  }

  return (
    <main className="min-h-screen px-2 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-5xl rounded-xl border border-white/10 bg-black/60 p-3 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20">
          <BackButton />
        </div>
        <div className="absolute right-4 top-3 z-20">
          <MenuOverlay current="brew-days" />
        </div>
        <BrewDayRoom
          eventId={params.id}
          notificationWarning={searchParams?.notificationWarning === "true"}
          batchStarted={searchParams?.batch_started === "1"}
        />
      </div>
    </main>
  );
}
