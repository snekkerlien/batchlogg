"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import PageHeading from "@/app/components/PageHeading";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function ErrorCard({ title, text, footer, children }: {
  title: string;
  text: string;
  /** Below the buttons. */
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { user } = useAuthContext();

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12 text-white sm:px-6">
      <div className="w-full max-w-lg rounded-xl border border-white/10 bg-black/60 p-6 text-center backdrop-blur-md sm:p-10">
        <PageHeading title={title} subtitle={text} />
        <div className="flex flex-wrap justify-center gap-3">
          {children}
          <Link
            href={user ? "/dashboard" : "/"}
            className="inline-flex min-h-11 items-center rounded-lg border border-white/20 bg-white/10 px-5 py-2 font-semibold transition hover:bg-white/20"
          >
            {user ? t("Go to dashboard") : t("Back to homepage")}
          </Link>
        </div>
        {footer}
      </div>
    </main>
  );
}
