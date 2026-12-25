"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { loadProfileOf } from "@/lib/auth/ownProfile";
import { savePreferredLanguage } from "@/app/actions/userPreferences";
import {
  isAvailableSiteLanguage,
  getPageLanguage,
  getInitialLanguage,
  languageStorageKey,
  type SiteLanguage,
} from "@/lib/i18n/language";
import { isLanguageLoaded, loadLanguage as downloadLanguage } from "@/lib/i18n/messages";

type LanguageContextValue = {
  language: SiteLanguage;
  setLanguage: (language: SiteLanguage) => Promise<void>;
  applyLanguage: (language: SiteLanguage) => void;
  saveError: string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuthContext();
  const pathname = usePathname();
  const userId = user?.id;
  const activeUserId = useRef(userId);
  activeUserId.current = userId;
  const revision = useRef(0);
  const [language, setLanguageState] = useState<SiteLanguage>("en");
  const currentLanguage = useRef<SiteLanguage>("en");
  const [saveError, setSaveError] = useState("");

  // The language on the screen only changes once its texts have been downloaded.
  const showLanguage = useCallback((next: SiteLanguage) => {
    currentLanguage.current = next;
    if (isLanguageLoaded(next)) {
      setLanguageState(next);
      return;
    }
    downloadLanguage(next)
      .then(() => {
        if (currentLanguage.current === next) setLanguageState(next);
      })
      .catch((error) => {
        console.error("Could not download the language", error);
        if (currentLanguage.current === next) {
          setSaveError("Could not load your saved language preference.");
        }
      });
  }, []);

  const applyLanguage = useCallback((next: SiteLanguage) => {
    if (!isAvailableSiteLanguage(next)) {
      throw new Error("This language is not available yet");
    }
    if (!activeUserId.current && next !== "en") {
      throw new Error("Language preferences require a signed-in account.");
    }
    revision.current += 1;
    showLanguage(next);
    if (activeUserId.current) {
      window.localStorage.setItem(languageStorageKey(activeUserId.current), next);
    }
  }, [showLanguage]);

  // Start the download while the sign-in is being checked, so the page doesn't change language late.
  useEffect(() => {
    for (const [key, stored] of Object.entries(window.localStorage)) {
      if (key.startsWith(`${languageStorageKey()}:`) && isAvailableSiteLanguage(stored)) {
        downloadLanguage(stored).catch((error) => console.error("Could not download the language", error));
      }
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = getPageLanguage(language, pathname);
  }, [language, pathname]);

  useEffect(() => {
    if (authLoading) return;
    const stored = userId ? window.localStorage.getItem(languageStorageKey(userId)) : null;
    applyLanguage(getInitialLanguage(userId, stored));
    setSaveError("");

    function onStorage(event: StorageEvent) {
      if (!userId || activeUserId.current !== userId || event.key !== languageStorageKey(userId) || !isAvailableSiteLanguage(event.newValue)) return;
      revision.current += 1;
      setSaveError("");
      showLanguage(event.newValue);
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [applyLanguage, authLoading, showLanguage, userId]);

  useEffect(() => {
    let active = true;
    if (authLoading || !userId) return;
    let requestId = 0;

    function loadLanguage() {
      const currentRequest = ++requestId;
      const loadRevision = revision.current;
      const isCurrent = () =>
        active && activeUserId.current === userId &&
        currentRequest === requestId && loadRevision === revision.current;

      loadProfileOf(userId)
        .then((data) => {
          if (!isCurrent()) return;
          setSaveError("");
          if (isAvailableSiteLanguage(data?.preferred_language)) {
            applyLanguage(data.preferred_language);
          } else if (!data) {
            applyLanguage("en");
          }
        }, (error: unknown) => {
          if (!isCurrent()) return;
          console.error("Could not load preferred language", error);
          setSaveError("Could not load your saved language preference.");
        });
    }

    loadLanguage();
    window.addEventListener("batchlogg-profile-created", loadLanguage);
    window.addEventListener("batchlogg-profile-restored", loadLanguage);

    return () => {
      active = false;
      window.removeEventListener("batchlogg-profile-created", loadLanguage);
      window.removeEventListener("batchlogg-profile-restored", loadLanguage);
    };
  }, [applyLanguage, authLoading, userId]);

  const setLanguage = useCallback(async (next: SiteLanguage) => {
    if (!isAvailableSiteLanguage(next)) {
      throw new Error("This language is not available yet");
    }

    if (authLoading) throw new Error("Account status is still loading. Please try again.");
    setSaveError("");
    await downloadLanguage(next);
    const previous = currentLanguage.current;
    if (!userId) {
      applyLanguage(next);
      return;
    }
    revision.current += 1;
    const saveRevision = revision.current;
    showLanguage(next);

    try {
      await savePreferredLanguage(next, userId);
      if (activeUserId.current === userId && revision.current === saveRevision) {
        applyLanguage(next);
      }
    } catch (error) {
      console.error("Could not save preferred language", error);
      if (activeUserId.current === userId && revision.current === saveRevision) {
        applyLanguage(previous);
        setSaveError("Your language preference could not be saved.");
      }
      throw error;
    }
  }, [applyLanguage, authLoading, showLanguage, userId]);

  const value = useMemo(
    () => ({ language, setLanguage, applyLanguage, saveError }),
    [language, setLanguage, applyLanguage, saveError]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("useLanguage must be used within LanguageProvider");
  return value;
}
