"use client";

import { maltExtract } from "@/lib/brewing/gravityEstimate";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** Optional extract of one malt. Shows what is used while it is empty. */
export function MaltExtractInput({ malt, index, onChange, className }: {
  malt: { name: string; ebc?: string; extract?: string };
  index: number;
  onChange: (extract: string) => void;
  className: string;
}) {
  const { t } = useTranslation();
  return (
    <input
      type="number"
      min="0"
      max="100"
      step="any"
      aria-label={`${t("Malt")} ${index + 1} ${t("Extract").toLowerCase()} (%)`}
      placeholder={`${t("Extract")} ${malt.name.trim() ? `${maltExtract({ ...malt, extract: "" }).percent}%` : "%"}`}
      value={malt.extract ?? ""}
      onChange={(event) => onChange(event.target.value)}
      className={className}
    />
  );
}

export function GuessedExtractNote({ names }: { names: string[] }) {
  const { t } = useTranslation();
  if (names.length === 0) return null;
  return (
    <p role="status" className="mt-2 text-sm text-white/60">
      {t("A typical extract is used for {malts}. Enter the number from the malt's data sheet for a better estimate.").replace("{malts}", () => names.join(", "))}
    </p>
  );
}
