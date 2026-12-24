"use client";

import Link from "next/link";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function ReplayLink({
  batchId,
  text,
  large = false,
}: {
  batchId: string;
  text?: string;
  large?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Link
      href={`/batch-replay/${encodeURIComponent(batchId)}`}
      className={`inline-flex items-center gap-1.5 rounded-lg border transition hover:bg-white/10 ${
        large
          ? "min-h-11 border-white/20 bg-black/50 px-4 py-2 text-sm font-semibold"
          : "border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs font-medium text-white/80 hover:border-white/20 hover:text-white sm:px-3 sm:text-sm"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 10a6.5 6.5 0 1 0 2-4.7L3.5 7.2M3.5 3.5v3.7h3.7M10 6.5V10l2.5 1.5" />
      </svg>
      {text ?? t("Replay")}
    </Link>
  );
}
