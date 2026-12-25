"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/lib/i18n/useTranslation";

// Only needed while there is an announcement.
const ReactMarkdown = dynamic(() => import("react-markdown"), { ssr: false });

const DISMISSED_ANNOUNCEMENT_KEY = "batchlogg-dismissed-announcement";

interface Announcement {
  id: string;
  title: string;
  body: string;
}

export default function SiteAnnouncementBanner() {
  const { t } = useTranslation();
  const { user, loading } = useAuthContext();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [dismissedAnnouncementId, setDismissedAnnouncementId] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;

    let active = true;
    setAnnouncement(null);

    if (!user) {
      setDismissedAnnouncementId(null);
      try {
        window.sessionStorage.removeItem(DISMISSED_ANNOUNCEMENT_KEY);
      } catch (error) {
        console.error("Could not clear dismissed site announcement", error);
      }
      return;
    }

    try {
      setDismissedAnnouncementId(
        window.sessionStorage.getItem(DISMISSED_ANNOUNCEMENT_KEY)
      );
    } catch (error) {
      console.error("Could not load dismissed site announcement", error);
      setDismissedAnnouncementId(null);
    }

    async function loadAnnouncement() {
      try {
        const response = await fetch("/api/changelog");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load announcement");
        if (!active) return;

        const nextAnnouncement = data.announcement ?? null;
        setAnnouncement(nextAnnouncement);
        setDismissedAnnouncementId((current) =>
          nextAnnouncement?.id === current ? current : null
        );
      } catch (error) {
        console.error("Could not load site announcement banner", error);
      }
    }

    void loadAnnouncement();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadAnnouncement();
    };
    const interval = window.setInterval(refreshWhenVisible, 5 * 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loading, user?.id]);

  if (!announcement || announcement.id === dismissedAnnouncementId) return null;

  return (
    <aside
      role="status"
      aria-label={t("Site announcement")}
      className="rounded-xl border border-white/10 bg-black/60 px-4 py-3 text-white backdrop-blur-md"
    >
      <div className="mx-auto flex items-center gap-3">
        <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-green-300">
          {t("Announcement")}
        </span>
        <div className="min-w-0 flex-1 text-sm leading-5 text-white/75 sm:flex sm:items-baseline sm:gap-2">
          <span className="font-medium text-white">{announcement.title}</span>
          <div className="min-w-0 [&_a]:text-green-300 [&_a]:underline [&_p+p]:mt-1 [&_strong]:font-semibold [&_ul]:ml-5 [&_ul]:list-disc">
            <ReactMarkdown>{announcement.body}</ReactMarkdown>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setDismissedAnnouncementId(announcement.id);
            try {
              window.sessionStorage.setItem(
                DISMISSED_ANNOUNCEMENT_KEY,
                announcement.id
              );
            } catch (error) {
              console.error("Could not save dismissed site announcement", error);
            }
          }}
          aria-label={t("Hide announcement")}
          className="shrink-0 px-1 py-1 text-xs text-white/50 hover:text-white"
        >
          {t("Hide")}
        </button>
      </div>
    </aside>
  );
}
