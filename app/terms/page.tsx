"use client";

import LegalPage from "@/app/components/LegalPage";
import { TERMS } from "@/lib/legal/terms";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function TermsPage() {
  const { t } = useTranslation();
  return (
    <LegalPage
      title={t("Terms of Service")}
      subtitle={t("The rules and conditions for using Batchlogg.")}
      text={TERMS}
    />
  );
}
