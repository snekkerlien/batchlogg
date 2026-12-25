"use client";

import PageLoading from "@/app/components/PageLoading";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { recallPage } from "@/lib/pageMemory";
import DashboardClient, { type DashboardContent } from "./DashboardClient";

export default function DashboardLoading() {
  const { t } = useTranslation();
  const { user } = useAuthContext();
  const remembered = recallPage<DashboardContent>(user?.id, "dashboard");

  if (remembered) {
    return (
      <main data-dashboard-page className="min-h-screen px-6 py-12 text-white">
        <DashboardClient content={remembered} preview />
      </main>
    );
  }
  return (
    <PageLoading as="main" className="flex min-h-screen items-center justify-center text-white">
      <div className="rounded-xl border border-white/10 bg-black/60 px-6 py-4 backdrop-blur-md">
        {t("Loading dashboard…")}
      </div>
    </PageLoading>
  );
}
