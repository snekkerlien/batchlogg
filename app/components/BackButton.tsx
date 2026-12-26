"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { showNavigationProgress } from "@/app/components/NavigationProgress";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function BackButton({ href }: { href?: string } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  const { user } = useAuthContext();
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const label = isAdminPath ? "Go back" : t("Go back");

  return (
    <div className="flex items-center gap-2 max-[359px]:gap-1">
      <button
        type="button"
        aria-label={label}
        onClick={() => {
          showNavigationProgress();
          if (href) {
            router.push(href);
          } else if (window.history.length > 1) {
            router.back();
          } else {
            router.replace("/dashboard");
          }
        }}
        className="flex items-center justify-center rounded-lg border border-white/20 bg-white/10 px-3 py-2 hover:bg-white/20 max-[359px]:px-2"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 19l-7-7 7-7" />
          <path d="M19 12H5" />
        </svg>
      </button>
      {user && (
        <Link
          href="/dashboard"
          aria-label={t("Dashboard")}
          title={t("Dashboard")}
          className="flex items-center justify-center rounded-lg border border-white/20 bg-white/10 px-3 py-2 hover:bg-white/20 max-[359px]:px-2"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m3 10 9-7 9 7" />
            <path d="M5 9v12h14V9" />
            <path d="M9 21v-7h6v7" />
          </svg>
        </Link>
      )}
    </div>
  );
}
