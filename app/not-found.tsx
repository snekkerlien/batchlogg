"use client";

import BugReport from "@/app/components/BugReport";
import ErrorCard from "@/app/components/ErrorCard";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <ErrorCard
      title={t("Page not found")}
      text={t("This page doesn't exist, or it is no longer shared.")}
      footer={<BugReport kind="not-found" t={t} />}
    />
  );
}
