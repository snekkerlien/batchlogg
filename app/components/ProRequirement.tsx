"use client";

import { useFeatureVisibility } from "@/lib/features/useFeatureVisibility";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** Says that Pro is needed, or that everyone has it while payments are off. */
export default function ProRequirement() {
  const { t } = useTranslation();
  const { payments } = useFeatureVisibility();
  return <>{payments ? t("Requires Pro access") : t("Free for every member for now")}</>;
}
