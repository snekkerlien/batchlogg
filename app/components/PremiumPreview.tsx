"use client";

import { useId, type ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function PremiumPreview({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className="mt-6 rounded-xl border border-white/10 bg-white/5 p-4 text-left sm:p-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="text-lg font-semibold text-green-300">{t("Preview")}</h2>
        <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-white/75">
          {t("Example data")}
        </span>
      </header>
      {children}
    </section>
  );
}
