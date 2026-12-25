"use client";

import Link from "next/link";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** Opens a recipe or a batch as a page that is made for paper. */
export default function PrintLink({ kind, id, sheet, volume, className }: {
  kind: "recipe" | "batch";
  id: string;
  sheet?: "recipe" | "brew-day" | "report";
  volume?: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const query = new URLSearchParams({ ...(sheet ? { sheet } : {}), ...(volume ? { volume: String(volume) } : {}) }).toString();
  return (
    <Link href={`/print/${kind}/${encodeURIComponent(id)}${query ? `?${query}` : ""}`} className={className}>
      {t("Print")}
    </Link>
  );
}
