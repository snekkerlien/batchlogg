"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import NotificationBell from "@/app/components/NotificationBell";
import PublicNavigationLinks from "@/app/components/PublicNavigationLinks";
import BackButton from "@/app/components/BackButton";
import PageHeading from "@/app/components/PageHeading";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { useTranslation } from "@/lib/i18n/useTranslation";
import MenuIcon from "@/app/components/MenuIcon";
import MenuShortcutsEditor from "@/app/components/MenuShortcutsEditor";
import {
  buildMenu,
  parseMenuPreferences,
  resolveHidden,
  resolveShortcuts,
  type MenuGroup,
  type MenuItem,
  type MenuPreferences,
} from "@/lib/navigation/menuLayout";

// Every page mounts its own menu, so remember the profile to avoid the picture flickering between pages.
type MenuProfile = { userId: string; username: string | null; avatarUrl: string | null };
let lastProfile: MenuProfile | null = null;

const ROW_CLASS = "flex min-h-[50px] w-full items-center justify-between rounded-[10px] px-2.5 py-1.5 text-left font-medium transition-colors hover:bg-white/[0.07] hover:text-white sm:min-h-10";
const ICON_BUTTON_CLASS = "flex h-[38px] items-center justify-center rounded-lg border border-white/20 bg-white/10 hover:bg-white/20";

export default function MenuOverlay({ current }: { current: string }) {
  return (
    <Suspense fallback={null}>
      <MenuOverlayContent current={current} />
    </Suspense>
  );
}

export function MenuEditorPage() {
  return (
    <Suspense fallback={null}>
      <MenuOverlayContent current="menu-customization" editorPage />
    </Suspense>
  );
}

function MenuOverlayContent({ current, editorPage = false }: { current: string; editorPage?: boolean }) {
  const { user, loading } = useAuthContext();
  const { t } = useTranslation();
  const [openPanel, setOpenPanel] = useState<"menu" | "account" | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [returnedFrom, setReturnedFrom] = useState<string | null>(null);
  const [profile, setProfile] = useState<MenuProfile | null>(lastProfile);
  const [navigationLoaded, setNavigationLoaded] = useState(false);
  const [navigationError, setNavigationError] = useState(false);
  const [canManageKegs, setCanManageKegs] = useState(false);
  const [gamesEnabled, setGamesEnabled] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [isDeveloper, setIsDeveloper] = useState(false);
  const [breweryReviewsEnabled, setBreweryReviewsEnabled] = useState(false);
  const [businessAccountsEnabled, setBusinessAccountsEnabled] = useState(false);
  const [taproomEnabled, setTaproomEnabled] = useState(false);
  const [hasPremiumAccess, setHasPremiumAccess] = useState<boolean | null>(null);
  const [premiumAccessError, setPremiumAccessError] = useState(false);
  const [preferences, setPreferences] = useState<MenuPreferences | null>(null);
  const [preferenceError, setPreferenceError] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; right: number; maxWidth: number } | null>(null);
  const currentUserId = useRef<string | null>(null);
  currentUserId.current = user?.id ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function closeMenu() {
    setOpenPanel(null);
  }

  function togglePanel(panel: "menu" | "account") {
    setOpenGroup(null);
    setReturnedFrom(null);
    setOpenPanel((open) => (open === panel ? null : panel));
  }

  useEffect(() => {
    let active = true;
    setPreferences(null);
    setPreferenceError("");
    if (!user?.id) return () => { active = false; };

    async function loadMenuPreferences() {
      try {
        const { data, error } = await supabaseBrowser
          .from("profiles")
          .select("menu_preferences")
          .eq("id", user.id)
          .maybeSingle();
        if (!active) return;
        if (error || !data) {
          console.error("Could not load menu shortcuts", error);
          setPreferenceError("Could not load your shortcuts. Please try again.");
          return;
        }
        setPreferences(parseMenuPreferences(data.menu_preferences));
      } catch (error) {
        console.error("Could not read menu shortcuts", error);
        if (active) setPreferenceError("Could not load your shortcuts. Please try again.");
      }
    }

    loadMenuPreferences();
    window.addEventListener("batchlogg-profile-restored", loadMenuPreferences);
    return () => {
      active = false;
      window.removeEventListener("batchlogg-profile-restored", loadMenuPreferences);
    };
  }, [user?.id, loadVersion]);

  useEffect(() => {
    if (!openPanel) return;

    function updatePosition() {
      const bounds = menuRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const viewportWidth = document.documentElement.clientWidth;
      const isPhone = window.matchMedia("(max-width: 639px)").matches;
      const right = isPhone ? 8 : Math.max(8, viewportWidth - bounds.right);
      const next = {
        top: bounds.bottom + window.scrollY + 8,
        right,
        maxWidth: Math.max(0, viewportWidth - right - 8),
      };
      setMenuPosition((previous) =>
        previous && previous.top === next.top && previous.right === next.right && previous.maxWidth === next.maxWidth
          ? previous
          : next
      );
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenPanel(null);
        (openPanel === "menu" ? menuButtonRef : accountButtonRef).current?.focus();
      }
    }

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(document.documentElement);
    if (menuRef.current) observer.observe(menuRef.current);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("keydown", handleKeyDown);
      observer.disconnect();
    };
  }, [openPanel]);

  useEffect(() => {
    let active = true;

    async function loadKegPermission() {
      let premiumAccessResolved = false;
      setPremiumAccessError(false);
      setNavigationError(false);
      try {
        const {
          data: { session },
        } = await supabaseBrowser.auth.getSession();

        if (!session) {
          if (active) {
            setCanManageKegs(false);
            setGamesEnabled(false);
            setIsAdmin(false);
            setIsModerator(false);
            setIsDeveloper(false);
            setBreweryReviewsEnabled(false);
            setBusinessAccountsEnabled(false);
            setTaproomEnabled(false);
            setHasPremiumAccess(false);
            premiumAccessResolved = true;
          }
          return;
        }

        const sessionResponse = await fetch("/api/session", {
          cache: "no-store",
          credentials: "include",
        });
        if (!sessionResponse.ok) {
          throw new Error(`Could not load membership role (${sessionResponse.status})`);
        }
        const sessionData: { role: string } = await sessionResponse.json();
        if (active) {
          setIsAdmin(sessionData.role === "admin" || sessionData.role === "developer");
          setIsModerator(sessionData.role === "moderator");
          setIsDeveloper(sessionData.role === "developer");
        }

        const response = await fetch("/api/profile", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Could not load keg permission (${response.status})`);
        }

        const profile = await response.json();
        if (active) {
          lastProfile = {
            userId: session.user.id,
            username: profile.username ?? null,
            avatarUrl: profile.avatar_url ?? null,
          };
          setProfile(lastProfile);
          setHasPremiumAccess(profile.has_premium_access === true);
          premiumAccessResolved = true;
          setCanManageKegs(
            profile.can_manage_kegs === true ||
            sessionData.role === "admin" ||
            sessionData.role === "developer"
          );
        }

        const featuresResponse = await fetch("/api/features", {
          cache: "no-store",
        });
        if (!featuresResponse.ok) {
          throw new Error(`Could not load feature settings (${featuresResponse.status})`);
        }
        const features = await featuresResponse.json();
        if (active) {
          setBreweryReviewsEnabled(features["brewery-reviews"] === true);
          setBusinessAccountsEnabled(features["business-accounts"] === true);
          setTaproomEnabled(features.taproom === true);
          setGamesEnabled(
            profile.games_enabled === true &&
            features["brewing-academy"] === true
          );
          setNavigationLoaded(true);
        }
      } catch (error) {
        console.error("Could not load navigation preferences", error);
        if (active) setNavigationError(true);
        if (active && !premiumAccessResolved) setPremiumAccessError(true);
      }
    }

    loadKegPermission();
    window.addEventListener("batchlogg-preferences-saved", loadKegPermission);

    function handleClickOutside(e: MouseEvent) {
      if (
        menuRef.current &&
        e.target instanceof Node &&
        !menuRef.current.contains(e.target) &&
        !dropdownRef.current?.contains(e.target)
      ) {
        setOpenPanel(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      active = false;
      window.removeEventListener("batchlogg-preferences-saved", loadKegPermission);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [loadVersion]);

  async function logout() {
    await supabaseBrowser.auth.signOut();
    router.refresh();
    router.replace("/");
  }

  async function saveMenuPreferences(next: MenuPreferences) {
    const userId = currentUserId.current;
    if (!userId || savingPreferences) return false;
    if (hasPremiumAccess !== true) {
      setPreferenceError(t("This feature requires Premium."));
      return false;
    }
    setSavingPreferences(true);
    setPreferenceError("");
    try {
      const validated = parseMenuPreferences(next);
      const { data: { session }, error: sessionError } = await supabaseBrowser.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session || session.user.id !== userId) throw new Error("The signed-in account changed");
      const { data, error } = await supabaseBrowser
        .from("profiles")
        .update({ menu_preferences: validated })
        .eq("id", userId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Profile not found");
      if (currentUserId.current !== userId) return false;
      setPreferences(validated);
      return true;
    } catch (error) {
      console.error("Could not save menu shortcuts", error);
      if (currentUserId.current === userId) {
        setPreferenceError("Could not save your shortcuts. Please try again.");
      }
      return false;
    } finally {
      setSavingPreferences(false);
    }
  }

  if (!user) {
    if (editorPage) {
      return (
        <main className="min-h-screen px-4 pb-10 pt-12 text-white">
          <div className="relative mx-auto w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 text-center backdrop-blur-md">
            <div className="absolute left-4 top-3"><BackButton /></div>
            <PageHeading title={t("Edit menu")} />
            <p className="mt-6">
              {loading ? t("Loading…") : <Link className="text-green-200 underline" href="/auth/login">{t("Log in")}</Link>}
            </p>
          </div>
        </main>
      );
    }
    return (
      <nav       aria-label={t("Public site navigation")} className="flex justify-end text-sm">
        <PublicNavigationLinks
          className="flex flex-wrap justify-end gap-x-3 gap-y-2 text-white/75"
          showAuthLinks={!loading}
        />
      </nav>
    );
  }

  if (editorPage && hasPremiumAccess !== true) {
    return (
      <main className="min-h-screen px-4 pb-10 pt-12 text-white">
        <div className="relative mx-auto w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 text-center backdrop-blur-md">
          <div className="absolute left-4 top-3"><BackButton /></div>
          <PageHeading title={t("Edit menu")} />
          <p className="mt-6">
            {premiumAccessError
              ? t("Could not verify Premium access")
              : hasPremiumAccess === false
                ? t("This feature requires Premium.")
                : t("Loading…")}
          </p>
          {hasPremiumAccess === false && (
            <Link className="mt-4 inline-block text-green-200 underline" href="/premium">
              {t("Explore Premium")}
            </Link>
          )}
        </div>
      </main>
    );
  }

  const primaryItems: MenuItem[] = [
    { href: "/dashboard", label: "Dashboard", key: "dashboard" },
    { href: "/batch-history", label: "Batch history", key: "batchhistorikk" },
    { href: "/my-recipes", label: "My recipes", key: "recipes" },
    { href: "/calendar", label: "Brew calendar", key: "calendar" },
    { href: "/inventory", label: "Inventory", key: "inventory" },
    ...(taproomEnabled || isDeveloper
      ? [{ href: "/taproom", label: "Taproom", key: "taproom" }]
      : []),
  ];
  const groups: MenuGroup[] = [
    {
      id: "tools",
      label: "Brewing tools",
      items: [
        { href: "/shopping-list", label: "Shopping list", key: "shopping-list" },
        { href: "/abv-tools", label: "Brewing calculators", key: "abvtools" },
        { href: "/brew-insights", label: "Brewing insights", key: "brew-insights" },
        { href: "/brew-days", label: "Shared Brew Days", key: "brew-days" },
        { href: "/notes", label: "Notes", key: "notes" },
        ...(canManageKegs
          ? [{ href: "/kegs", label: "Kegs", key: "kegs" }]
          : []),
      ],
    },
    {
      id: "community",
      label: "Community",
      items: [
        { href: "/recipes", label: "Public recipes", key: "recipes" },
        { href: "/community/friends", label: "Friends", key: "friends" },
        { href: "/community/messages", label: "Messages", key: "messages" },
        { href: "/community/forum", label: "Forum", key: "forum" },
        { href: "/members", label: "Members", key: "profiles" },
        ...(breweryReviewsEnabled || isDeveloper
          ? [{ href: "/business", label: "Beer & Brewing Reviews", key: "breweries" }]
          : []),
        ...(isDeveloper || gamesEnabled
          ? [{ href: "/games", label: "Brewing Academy", key: "games" }]
          : []),
      ],
    },
  ];
  // Shown behind the profile picture.
  const accountGroups: MenuGroup[] = [
    {
      id: "account",
      label: "Account",
      items: [
        { href: "/my-account", label: "My account", key: "account" },
        ...(businessAccountsEnabled || isDeveloper
          ? [{ href: "/business/manage", label: "Business account", key: "brewery" }]
          : []),
        { href: "/settings", label: "Settings", key: "settings" },
      ],
    },
    ...(isAdmin || isModerator
      ? [
          {
            id: "admin",
            label: isModerator && !isAdmin ? "Moderation" : "Admin",
            items: [
              ...(isAdmin
                ? [
                    { href: "/admin", label: "Admin panel", key: "admin" },
                    { href: "/admin/roadmap", label: "Roadmap", key: "admin-roadmap" },
                  ]
                : [
                    { href: "/admin/roadmap", label: "Roadmap", key: "admin-roadmap" },
                    { href: "/admin/community-reports", label: "Community reports", key: "community-reports" },
                    { href: "/admin/moderation", label: "Member moderation", key: "member-moderation" },
                  ]),
              ...(isDeveloper
                ? [{ href: "/admin/feature-rollout", label: "Feature rollout", key: "feature-rollout" }]
                : []),
            ],
          },
        ]
      : []),
  ];
  const shortcutChoices = [...primaryItems, ...groups.flatMap((group) => group.items)];
  const shortcuts = resolveShortcuts(preferences, shortcutChoices.map((item) => item.href));
  const hiddenPages = resolveHidden(preferences);
  const mainMenu = buildMenu(shortcuts, hiddenPages, primaryItems, groups);
  const accountName = (profile?.userId === user.id && profile?.username) || t("My account");
  const avatarUrl = (profile?.userId === user.id && profile?.avatarUrl) || "/default-avatar.png";

  function isActiveItem(item: { href: string; key: string }) {
    if (current === "admin" && isModerator && !isAdmin) {
      return pathname === item.href || pathname.startsWith(`${item.href}/`);
    }
    if (item.key === "admin-roadmap" || item.key === "feature-rollout") {
      return pathname === item.href || pathname.startsWith(`${item.href}/`);
    }
    if (item.key === "admin" && ["/admin/roadmap", "/admin/feature-rollout"].some((href) => pathname.startsWith(href))) {
      return false;
    }
    if (current === "brewery" && pathname.startsWith("/business")) {
      return item.href === (pathname.startsWith("/business/manage") ? "/business/manage" : "/business");
    }
    return item.key === current &&
      (pathname === item.href || pathname.startsWith(`${item.href}/`));
  }

  function itemLabel(item: { label: string }) {
    return pathname.startsWith("/admin") ? item.label : t(item.label);
  }

  function itemHref(item: MenuItem) {
    if (item.key !== "messages") return item.href;
    const query = searchParams.toString();
    const returnTo = pathname === "/community/messages"
      ? searchParams.get("return_to")
      : `${pathname}${query ? `?${query}` : ""}`;
    return returnTo ? `${item.href}?return_to=${encodeURIComponent(returnTo)}` : item.href;
  }

  function renderLink(item: MenuItem) {
    const active = isActiveItem(item);
    return (
      <Link key={item.href} href={itemHref(item)} onClick={closeMenu} aria-current={active ? "page" : undefined}
        className={`${ROW_CLASS} ${active ? "bg-white/[0.08] text-white" : "text-white/75"}`}>
        {itemLabel(item)}
      </Link>
    );
  }

  function renderGroupButton(group: MenuGroup) {
    return (
      <button key={group.id} type="button" autoFocus={returnedFrom === group.id}
        onClick={() => setOpenGroup(group.id)}
        className={`${ROW_CLASS} ${group.items.some(isActiveItem) ? "text-white" : "text-white/75"}`}>
        {itemLabel(group)}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 opacity-50"><path d="m9 6 6 6-6 6" /></svg>
      </button>
    );
  }

  function renderGroup(group: MenuGroup) {
    return (
      <nav key={group.id} aria-label={t("{group} navigation").replace("{group}", itemLabel(group))}>
        <button type="button" autoFocus aria-label={`${t("Back")}: ${itemLabel(group)}`}
          onClick={() => {
            setReturnedFrom(group.id);
            setOpenGroup(null);
          }}
          className="mb-1 flex min-h-[50px] w-full items-center gap-2.5 rounded-[10px] px-2.5 py-1 text-left text-[17px] font-bold hover:bg-white/[0.07] sm:min-h-10 sm:text-[15px]">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 opacity-50"><path d="m15 6-6 6 6 6" /></svg>
          {itemLabel(group)}
        </button>
        {group.items.map(renderLink)}
      </nav>
    );
  }

  const accountItems = accountGroups[0].items;
  const accountFolders = accountGroups.slice(1);
  const openedGroup = (openPanel === "menu" ? mainMenu.groups : accountFolders).find((group) => group.id === openGroup);

  const menu = (
    <div ref={menuRef} className="relative inline-flex">
      <div className="flex items-center gap-2">
        <NotificationBell onOpen={closeMenu} />
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => togglePanel("menu")}
          aria-label={openPanel === "menu" ? t("Close navigation menu") : t("Open navigation menu")}
          aria-expanded={openPanel === "menu"}
          aria-controls="navigation-menu"
          className={`${ICON_BUTTON_CLASS} px-3`}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="4" y1="6" x2="20" y2="6" />
            <line x1="4" y1="12" x2="20" y2="12" />
            <line x1="4" y1="18" x2="20" y2="18" />
          </svg>
        </button>
        <button
          ref={accountButtonRef}
          type="button"
          onClick={() => togglePanel("account")}
          aria-label={openPanel === "account" ? t("Close account menu") : t("Open account menu")}
          aria-expanded={openPanel === "account"}
          aria-controls="account-menu"
          className={`${ICON_BUTTON_CLASS} w-[42px]`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
        </button>
      </div>

      {openPanel && menuPosition && createPortal(
        <div
          id={openPanel === "menu" ? "navigation-menu" : "account-menu"}
          ref={dropdownRef}
          className={`absolute z-[70] rounded-2xl border border-white/[0.12] bg-[rgb(10_10_10/0.96)] p-3.5 text-left text-base text-white shadow-2xl backdrop-blur-lg max-[380px]:p-2.5 sm:p-3 sm:text-sm ${
            openPanel === "menu" ? "max-sm:left-2 sm:w-[324px]" : "w-[290px] sm:w-60"
          }`}
          style={{ top: menuPosition.top, right: menuPosition.right, maxWidth: menuPosition.maxWidth }}
        >
          {openedGroup ? renderGroup(openedGroup) : openPanel === "menu" ? (
            <>
              <nav aria-label={t("Shortcuts")} className="mb-2 grid grid-cols-2 gap-1 sm:gap-y-0.5">
                {mainMenu.shortcuts.map((item) => {
                  const active = isActiveItem(item);
                  return (
                    <Link key={item.href} href={itemHref(item)} onClick={closeMenu} aria-current={active ? "page" : undefined}
                      className={`flex min-h-14 min-w-0 items-center gap-3 rounded-[10px] px-2.5 py-1.5 font-medium leading-tight transition-colors hover:bg-white/[0.08] hover:text-white max-[380px]:gap-2.5 max-[380px]:px-2 max-[380px]:text-sm sm:min-h-[46px] sm:gap-2.5 ${
                        active ? "bg-white/[0.08] text-white" : "text-white/85"
                      }`}>
                      <MenuIcon href={item.href} className="h-6 w-6 sm:h-5 sm:w-5" />
                      <span className="min-w-0 break-words">{itemLabel(item)}</span>
                    </Link>
                  );
                })}
              </nav>
              {mainMenu.groups.map(renderGroupButton)}
              <div className={`mt-2 items-center justify-center gap-2 border-t border-white/10 px-2.5 pt-2.5 ${hasPremiumAccess === true ? "flex" : "hidden md:flex [.desktop-app_&]:hidden"}`}>
                {/* globals.css hides download links on phones and inside the desktop app; Edit is then centered. */}
                <Link href="/download-app" onClick={closeMenu} aria-current={current === "download-app" ? "page" : undefined}
                  className="mr-auto inline-flex min-h-8 items-center font-medium text-white/75 transition-colors hover:text-white">
                  {itemLabel({ label: "Download desktop app" })}
                </Link>
                {hasPremiumAccess === true && (
                  <Link href="/menu-customization" onClick={closeMenu} aria-label={itemLabel({ label: "Edit menu" })}
                    aria-current={editorPage ? "page" : undefined}
                    className="inline-flex min-h-11 items-center rounded-md border border-white/20 px-4 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white sm:min-h-8 sm:px-2.5 sm:text-xs">
                    {itemLabel({ label: "Edit" })}
                  </Link>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 px-2.5 pb-2.5 pt-1 font-bold">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={avatarUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                <span className="min-w-0 truncate">{accountName}</span>
              </div>
              <nav aria-label={t("Account")}>
                {accountItems.map(renderLink)}
                {accountFolders.map(renderGroupButton)}
              </nav>
              <button type="button" onClick={logout} className={`${ROW_CLASS} text-white/75`}>{t("Log out")}</button>
            </>
          )}
        </div>,
        document.body
      )}
    </div>
  );

  if (!editorPage) return menu;

  const editorError = preferenceError || (navigationError && !navigationLoaded ? "Could not load your shortcuts. Please try again." : "");

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-4 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20"><BackButton /></div>
        <div className="absolute right-4 top-3 z-20">{menu}</div>
        <PageHeading
          title={t("Edit menu")}
          subtitle={t("Choose up to six pages to keep at the top of your menu. The rest stay in the lists below them, and you can hide the ones you don’t use.")}
        />
        <div className="mx-auto mt-6 max-w-xl">
          {preferences && navigationLoaded ? (
            <MenuShortcutsEditor
              key={user.id}
              initial={{ shortcuts, hidden: hiddenPages }}
              items={shortcutChoices}
              saving={savingPreferences}
              onSave={(next) => saveMenuPreferences({ ...preferences, ...next })}
            />
          ) : !editorError && (
            <p className="text-center text-sm text-white/60">{t("Loading…")}</p>
          )}
          {editorError && (
            <div className="mt-4 text-center text-sm">
              <p role="alert" className="text-red-300">{t(editorError)}</p>
              {!(preferences && navigationLoaded) && (
                <button type="button" onClick={() => setLoadVersion((version) => version + 1)}
                  className="mt-2 min-h-11 text-green-200 underline">{t("Retry")}</button>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
