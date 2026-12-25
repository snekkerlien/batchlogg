import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { loadTapList } from "@/lib/taproom/tapList";
import { getMessage, loadLanguage } from "@/lib/i18n/messages";
import TapListClient from "./TapListClient";
import { TAP_LIST_TEXTS } from "./texts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tap list",
  description: "See what is on tap.",
  robots: { index: false, follow: false },
  // The link is the only key to the page, so it is not passed on to other sites.
  referrer: "no-referrer",
};

export default async function TapListPage({ params }: { params: { token: string } }) {
  const tapList = await loadTapList(supabaseServer().serviceRole, params.token);
  if (!tapList) notFound();
  await loadLanguage(tapList.language);
  const texts = Object.fromEntries(TAP_LIST_TEXTS.map((key) => [key, getMessage(tapList.language, key)]));
  return <TapListClient token={params.token} initial={tapList} texts={texts} />;
}
