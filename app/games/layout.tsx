import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { requireVisibleFeature } from "@/lib/features/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function GamesLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { supabase } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login?redirect=%2Fgames");

  await requireVisibleFeature("brewing-academy");

  return children;
}
