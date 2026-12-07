"use client";

import { useTranslation } from "@/lib/i18n/useTranslation";

export default function YeastPackageCountField({
  defaultValue,
}: {
  defaultValue?: number | string | null;
}) {
  const { t } = useTranslation();

  return (
    <div>
      <label htmlFor="yeast-package-count" className="mb-1 block font-semibold">
        {t("Yeast package count")}
      </label>
      <input
        id="yeast-package-count"
        name="yeast_package_count"
        type="number"
        min="1"
        max="2147483647"
        step="1"
        defaultValue={defaultValue ?? ""}
        className="w-full rounded border border-white/20 bg-black/40 p-3"
      />
      <p className="mt-1 text-sm text-white/60">
        {t("Optional; leave blank if unknown.")}
      </p>
    </div>
  );
}
