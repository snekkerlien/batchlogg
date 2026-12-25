"use client";

import LegalPage from "@/app/components/LegalPage";
import { PRIVACY } from "@/lib/legal/privacy";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <LegalPage
      title={t("Privacy Policy")}
      subtitle={t("How Batchlogg collects, stores, and protects your data.")}
      text={PRIVACY}
    />
  );
}
