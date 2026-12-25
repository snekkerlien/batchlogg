"use client";

import { useEffect, useState } from "react";
import type { SiteLanguage } from "./language";
import { isLanguageLoaded, loadLanguage } from "./messages";

/** The language to show texts in: English until the chosen language has been downloaded. */
export function useLoadedLanguage(language: SiteLanguage): SiteLanguage {
  const [, setLoadedLanguage] = useState<SiteLanguage>("en");

  useEffect(() => {
    let active = true;
    loadLanguage(language)
      .then(() => { if (active) setLoadedLanguage(language); })
      .catch((error) => console.error("Could not load the language", error));
    return () => { active = false; };
  }, [language]);

  return isLanguageLoaded(language) ? language : "en";
}
