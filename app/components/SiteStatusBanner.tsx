"use client";

import { useEffect, useState } from "react";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function SiteStatusBanner() {
  const { t } = useTranslation();
  const { user, loading } = useAuthContext();
  const userId = user?.id;
  const [status, setStatus] = useState<{ userId: string; message: string } | null>(null);

  useEffect(() => {
    if (loading || !userId) return;
    let active = true;
    async function loadStatus() {
      try {
        const response = await fetch("/api/site-status");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load site status");
        if (active) setStatus({ userId, message: data.maintenanceNotice ?? "" });
      } catch (error) {
        console.error("Could not load site status banner", error);
      }
    }
    void loadStatus();
    window.addEventListener("site-status-updated", loadStatus);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadStatus();
    };
    const interval = window.setInterval(refreshWhenVisible, 5 * 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.removeEventListener("site-status-updated", loadStatus);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loading, userId]);

  if (loading || !userId || !status || status.userId !== userId || !status.message) return null;

  return (
    <aside
      data-site-status
      role="status"
      className="rounded-xl border border-green-300/20 bg-black/60 px-4 py-2 text-center text-sm text-green-100 backdrop-blur-md"
    >
      <span className="font-semibold">{t("Service notice:")}</span> {status.message}
    </aside>
  );
}
