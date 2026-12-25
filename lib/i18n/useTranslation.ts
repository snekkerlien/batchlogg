"use client";

import { useCallback, useRef } from "react";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/app/components/LanguageProvider";
import { getMessage, type MessageKey } from "./messages";
import { getPageLanguage } from "./language";

export function useTranslation() {
  const { language: preferredLanguage } = useLanguage();
  const pathname = usePathname();
  const language = getPageLanguage(preferredLanguage, pathname);
  const currentLanguage = useRef(language);
  currentLanguage.current = language;
  // Always the same function, so switching language doesn't make pages load their data again.
  // A useMemo with translated text needs `language` in its dependencies.
  const t = useCallback(
    (key: MessageKey) => getMessage(currentLanguage.current, key),
    []
  );
  // For dates and numbers. Without it they follow the browser, which can have another language.
  const locale = language === "nb" ? "nb-NO" : "en-GB";
  return { t, language, locale };
}
