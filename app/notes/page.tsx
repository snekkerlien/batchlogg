import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SiteGuide from "@/app/components/SiteGuide";
import NotesClient from "./NotesClient";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Notes",
  robots: { index: false, follow: false },
};

export default async function NotesPage({
  searchParams,
}: {
  searchParams?: { id?: string };
}) {
  const { supabase } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/auth/login?redirect=${encodeURIComponent("/notes")}`);

  return (
    <main className="min-h-screen px-4 py-10 text-white sm:px-6">
      <div className="mx-auto max-w-6xl">
        <NotesClient initialNoteId={searchParams?.id ?? null} />
        <SiteGuide page="notes" />
      </div>
    </main>
  );
}
