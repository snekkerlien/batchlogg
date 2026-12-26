"use client";

import {
  ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Toaster } from "react-hot-toast";
import { AuthProvider, useAuthContext } from "../providers/AuthProvider";
import { useSupabaseSessionSync } from "../../lib/supabase/syncSession";
import { supabaseBrowser } from "../../lib/supabase/supabaseBrowser";
import SiteAnnouncementBanner from "../components/SiteAnnouncementBanner";
import MuteCountdownBanner from "../components/MuteCountdownBanner";
import { UnitsProvider } from "../components/Units";
import { LanguageProvider } from "../components/LanguageProvider";
import TranslatedText from "../components/TranslatedText";
import SiteStatusBanner from "../components/SiteStatusBanner";
import SiteFooter from "../components/SiteFooter";
import AcquisitionSourceTracker from "../components/AcquisitionSourceTracker";
import NavigationProgress from "../components/NavigationProgress";
import {
  applyAccentColor,
  DEFAULT_ACCENT_COLOR,
  forgetAccentColor,
  isAccentColor,
  rememberAccentColor,
  rememberedAccentUser,
} from "../../lib/theme/accentColor";
import { recordPage, startBugRecorder } from "../../lib/bugReports/recorder";
import { isDesktopApp } from "../../lib/desktopApp";
import { loadProfileOf } from "../../lib/auth/ownProfile";
import { getErrorMessage, saveDownload } from "../../lib/desktopDownloads";
import {
  getReducedMotionPreference,
  REDUCED_MOTION_EVENT,
} from "../../lib/accessibility/reducedMotion";

// Before anything else runs, so early errors are part of a bug report too.
startBugRecorder();

// These open on top of the page now and then, so the page doesn't wait for their code.
const ChangelogNotice = dynamic(() => import("../components/ChangelogNotice"), { ssr: false });
const FirstLoginSetup = dynamic(() => import("../components/FirstLoginSetup"), { ssr: false });
const PremiumWelcome = dynamic(() => import("../components/PremiumWelcome"), { ssr: false });
const BatchGuide = dynamic(() => import("../components/BatchGuide"), { ssr: false });

function UserAccentTheme({ children }: { children: ReactNode }) {
  const { user, loading } = useAuthContext();
  const [preferencesRevision, setPreferencesRevision] = useState(0);

  useEffect(() => {
    function onPreferencesSaved() {
      setPreferencesRevision((current) => current + 1);
    }
    window.addEventListener("batchlogg-preferences-saved", onPreferencesSaved);
    return () => {
      window.removeEventListener("batchlogg-preferences-saved", onPreferencesSaved);
    };
  }, []);

  useEffect(() => {
    // Until it's known who is signed in, the remembered color stays.
    if (loading) return;
    let current = true;

    if (!user) {
      applyAccentColor(DEFAULT_ACCENT_COLOR);
      forgetAccentColor();
      return;
    }

    if (rememberedAccentUser() !== user.id) applyAccentColor(DEFAULT_ACCENT_COLOR);

    async function loadAccentColor() {
      let data;
      try {
        data = await loadProfileOf(user.id);
      } catch (error) {
        console.error("Could not load account accent color", error);
        return;
      }
      if (!current) return;

      const accentColor = isAccentColor(data?.theme_accent_color)
        ? data.theme_accent_color
        : DEFAULT_ACCENT_COLOR;
      applyAccentColor(accentColor);
      rememberAccentColor(user.id, accentColor);
    }

    void loadAccentColor();

    return () => {
      current = false;
    };
  }, [user?.id, loading, preferencesRevision]);

  return <>{children}</>;
}

export default function ClientLayout({ children }: { children: ReactNode }) {
  useSupabaseSessionSync();
  const pathname = usePathname();
  const isBannedPage = pathname === "/banned";
  // The tap list is made for guests and tablets by the taps, so it has no site messages.
  const isTapList = pathname.startsWith("/taplist/");
  const [desktopActionError, setDesktopActionError] = useState("");
  const [reducedMotion, setReducedMotion] = useState(true);
  const mainContentRef = useRef<HTMLDivElement>(null);
  const previousPathname = useRef(pathname);
  const trackedPathname = useRef<string | null>(null);
  const firstPathname = useRef(pathname);
  const hasNavigated = useRef(false);
  if (pathname !== firstPathname.current) hasNavigated.current = true;

  useEffect(() => {
    let active = true;
    const { data: listener } = supabaseBrowser.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" || !session?.access_token) return;
      void fetch("/api/analytics", {
        method: "POST",
        body: JSON.stringify({ type: "sign_in" }),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
      })
        .then((response) => {
          if (!response.ok) throw new Error(`Analytics request failed (${response.status})`);
        })
        .catch((error) => {
          if (active) console.error("Could not record sign-in analytics", error);
        });
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => recordPage(window.location.href), [pathname]);

  useEffect(() => {
    if (trackedPathname.current === pathname) return;
    trackedPathname.current = pathname;

    let active = true;
    void (async () => {
      try {
        const {
          data: { session },
        } = await supabaseBrowser.auth.getSession();
        const response = await fetch("/api/analytics", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session?.access_token
              ? { Authorization: `Bearer ${session.access_token}` }
              : {}),
          },
          body: JSON.stringify({ type: "page_view", pathname }),
        });
        if (!response.ok) {
          throw new Error(`Analytics request failed (${response.status})`);
        }
      } catch (error) {
        if (active) console.error("Could not record page-view analytics", error);
      }
    })();
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    const updateMotionPreference = () => {
      const shouldReduceMotion = getReducedMotionPreference();
      setReducedMotion(shouldReduceMotion);
      document.documentElement.dataset.reducedMotion = String(shouldReduceMotion);
    };

    const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
    updateMotionPreference();
    window.addEventListener(REDUCED_MOTION_EVENT, updateMotionPreference);
    motionMedia.addEventListener("change", updateMotionPreference);
    return () => {
      window.removeEventListener(REDUCED_MOTION_EVENT, updateMotionPreference);
      motionMedia.removeEventListener("change", updateMotionPreference);
    };
  }, []);

  useLayoutEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    let frame = 0;
    let attempts = 0;

    const focusNewPage = () => {
      const mainContent = mainContentRef.current;
      if (mainContent?.dataset.routePath === pathname) {
        mainContent.focus({ preventScroll: true });
        return;
      }
      if (attempts < 300) {
        attempts += 1;
        frame = window.requestAnimationFrame(focusNewPage);
      }
    };

    frame = window.requestAnimationFrame(focusNewPage);
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  useEffect(() => {
    if (!isDesktopApp()) return;

    document.body.classList.add("desktop-app");
    return () => {
      document.body.classList.remove("desktop-app");
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;

    async function handleDesktopKeydown(event: KeyboardEvent) {
      if (event.key !== "F11" || event.repeat || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      event.preventDefault();
      setDesktopActionError("");
      try {
        await invoke("toggle_fullscreen");
      } catch (error) {
        console.error("Could not toggle fullscreen", error);
        setDesktopActionError(getErrorMessage(error, "Could not toggle fullscreen."));
      }
    }

    async function handleDesktopLink(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        (event.button !== 0 && !(event.type === "auxclick" && event.button === 1))
      ) return;
      if (!(event.target instanceof Element)) return;

      const anchor = event.target.closest("a");
      if (!(anchor instanceof HTMLAnchorElement)) return;

      if (anchor.hasAttribute("download")) {
        if (event.type !== "click") return;
        event.preventDefault();
        setDesktopActionError("");
        try {
          const response = await fetch(anchor.href, {
            credentials: "include",
            cache: "no-store",
          });
          if (!response.ok) throw new Error(`Download failed (${response.status})`);
          await saveDownload(await response.blob(), anchor.download || "download");
        } catch (error) {
          console.error("Could not download file", error);
          setDesktopActionError(getErrorMessage(error, "Could not download the file."));
        }
        return;
      }

      let url: URL;
      try {
        url = new URL(anchor.href);
      } catch {
        return;
      }
      if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) return;
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin === window.location.origin
      ) {
        return;
      }

      event.preventDefault();
      setDesktopActionError("");
      try {
        await openUrl(url.href);
      } catch (error) {
        console.error("Could not open external link", error);
        setDesktopActionError(getErrorMessage(error, "Could not open that link. Please try again."));
      }
    }

    document.addEventListener("click", handleDesktopLink, true);
    document.addEventListener("auxclick", handleDesktopLink, true);
    document.addEventListener("keydown", handleDesktopKeydown);
    return () => {
      document.removeEventListener("click", handleDesktopLink, true);
      document.removeEventListener("auxclick", handleDesktopLink, true);
      document.removeEventListener("keydown", handleDesktopKeydown);
    };
  }, []);

  return (
    <AuthProvider>
      <UserAccentTheme>
        <LanguageProvider>
        <UnitsProvider>
        <AcquisitionSourceTracker />
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
    <a href="#main-content" className="skip-to-content">
      <TranslatedText text="Skip to main content" />
    </a>
    {!isBannedPage && <FirstLoginSetup />}
        {!isBannedPage && <PremiumWelcome />}
        {!isBannedPage && (
          <Suspense fallback={null}>
            <BatchGuide />
          </Suspense>
        )}
        <div className="site-banners relative z-[80] mx-auto max-w-3xl space-y-2 px-3 pt-2 empty:hidden">
          {!isBannedPage && !isTapList && <SiteAnnouncementBanner />}
          {!isBannedPage && !isTapList && pathname !== "/" && pathname !== "/install" && <SiteStatusBanner />}
          {!isBannedPage && <MuteCountdownBanner />}
          {desktopActionError && (
            <p role="alert" className="rounded-lg bg-red-950/80 p-3 text-center text-sm text-red-200">
              {desktopActionError}
            </p>
          )}
        </div>
        {!isBannedPage && (
          <>
            {!isTapList && <ChangelogNotice />}
            <Toaster
              position="top-center"
              toastOptions={{
                style: {
                  background: "#111",
                  color: "#fff",
                  border: "1px solid #333",
                },
              }}
            />
          </>
        )}

        {/* No exit animation: Next.js already shows the new page inside the leaving one, so the page would load twice. */}
          <div
            ref={mainContentRef}
            key={pathname}
            data-route-path={pathname}
            id="main-content"
            tabIndex={-1}
            aria-labelledby="main-content-label"
            className={`relative z-0 focus:outline-none ${hasNavigated.current && !reducedMotion ? "page-enter" : ""}`}
          >
            <span id="main-content-label" className="sr-only"><TranslatedText text="Main content" /></span>
            {children}
          </div>
        {!isBannedPage && <SiteFooter />}
        </UnitsProvider>
        </LanguageProvider>
      </UserAccentTheme>
    </AuthProvider>
  );
}
