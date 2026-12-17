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
import MenuCustomizer from "@/app/components/MenuCustomizer";
import {
  MAX_MENU_PRESETS,
  mergeMenuLayout,
  parseMenuPreferences,
  visibleMenuGroups,
  type MenuGroup,
  type MenuLayout,
  type MenuPreferences,
} from "@/lib/navigation/menuLayout";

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
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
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
  const [editingPreset, setEditingPreset] = useState<string | null | undefined>(undefined);
  const [confirmDeletePreset, setConfirmDeletePreset] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; right: number; maxWidth: number } | null>(null);
  const currentUserId = useRef<string | null>(null);
  currentUserId.current = user?.id ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!menuOpen) return;
    let activeGroup: string | null = null;
    if (current === "admin" || current === "kegs") {
      activeGroup = isModerator && !isAdmin
        ? pathname.startsWith("/admin/roadmap") ? "admin" : null
        : "admin";
    } else if (current === "recipes") {
      activeGroup = pathname.startsWith("/my-recipes")
        ? null
        : "community";
    } else if (current === "brewery") {
      activeGroup = pathname.startsWith("/business/manage") ? "account" : "tools";
    } else {
      const groupByCurrent: Record<string, string> = {
        "shopping-list": "tools",
        "brew-days": "tools",
        notes: "tools",
        "brew-insights": "tools",
        abvtools: "tools",
        breweries: "tools",
        games: "tools",
        profiles: "community",
        friends: "community",
        messages: "community",
        forum: "community",
        account: "account",
        settings: "account",
      };
      activeGroup = groupByCurrent[current] ?? null;
    }
    const activePreset = preferences?.presets.find((preset) => preset.id === preferences.activeId);
    if (activePreset) {
      const match = activePreset.layout.groups
        .flatMap((group) => group.items.map((href) => ({ group, href })))
        .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
        .sort((a, b) => b.href.length - a.href.length)[0];
      if (match) {
        activeGroup = match.group.id;
      }
    }
    setExpandedGroups(activeGroup ? [activeGroup] : []);
  }, [menuOpen, current, pathname, isAdmin, isModerator, canManageKegs, preferences]);

  useEffect(() => {
    let active = true;
    setPreferences(null);
    setPreferenceError("");
    setEditingPreset(undefined);
    setConfirmDeletePreset(false);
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
          console.error("Could not load menu presets", error);
          setPreferenceError(
            error && ["42703", "PGRST204"].includes(error.code ?? "")
              ? "Apply the menu presets database migration to customize the menu."
              : "Could not load menu presets. Please try again."
          );
          return;
        }
        setPreferences(parseMenuPreferences(data.menu_preferences));
      } catch (error) {
        console.error("Could not read menu presets", error);
        if (active) setPreferenceError("Could not load menu presets. Please try again.");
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
    if (!menuOpen) return;

    function updatePosition() {
      const bounds = menuButtonRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const viewportWidth = document.documentElement.clientWidth;
      const right = Math.max(8, viewportWidth - bounds.right);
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
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(document.documentElement);
    if (menuButtonRef.current) observer.observe(menuButtonRef.current);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("keydown", handleKeyDown);
      observer.disconnect();
    };
  }, [menuOpen]);

  useEffect(() => {
    let active = true;

    async function loadKegPermission() {
      let premiumAccessResolved = false;
      setPremiumAccessError(false);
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
        }
      } catch (error) {
        console.error("Could not load navigation preferences", error);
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
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      active = false;
      window.removeEventListener("batchlogg-preferences-saved", loadKegPermission);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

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
      console.error("Could not save menu presets", error);
      if (currentUserId.current === userId) {
        setPreferenceError("Could not save menu presets. Please try again.");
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

  const primaryItems: { href: string; label: string; key: string }[] = [
    { href: "/dashboard", label: "Dashboard", key: "dashboard" },
    ...(taproomEnabled || isDeveloper
      ? [{ href: "/taproom", label: "Taproom", key: "taproom" }]
      : []),
    { href: "/batch-history", label: "Batch history", key: "batchhistorikk" },
    { href: "/my-recipes", label: "My recipes", key: "recipes" },
    { href: "/inventory", label: "Inventory", key: "inventory" },
    { href: "/calendar", label: "Brew calendar", key: "calendar" },
  ];
  const groups: MenuGroup[] = [
    {
      id: "tools",
      label: "More tools",
      items: [
        { href: "/shopping-list", label: "Shopping list", key: "shopping-list" },
        { href: "/brew-insights", label: "Brewing insights", key: "brew-insights" },
        { href: "/abv-tools", label: "Brewing calculators", key: "abvtools" },
        { href: "/brew-days", label: "Shared Brew Days", key: "brew-days" },
        { href: "/notes", label: "Notes", key: "notes" },
        ...(breweryReviewsEnabled || isDeveloper
          ? [{ href: "/business", label: "Beer & Brewing Reviews", key: "breweries" }]
          : []),
        ...(isDeveloper || gamesEnabled
          ? [{ href: "/games", label: "Brewing Academy", key: "games" }]
          : []),
      ],
    },
    {
      id: "community",
      label: "Community",
      items: [
        { href: "/members", label: "Members", key: "profiles" },
        { href: "/recipes", label: "Public recipes", key: "recipes" },
        { href: "/community/friends", label: "Friends", key: "friends" },
        { href: "/community/messages", label: "Messages", key: "messages" },
        { href: "/community/forum", label: "Forum", key: "forum" },
      ],
    },
    ...(isAdmin || isModerator || canManageKegs
      ? [
          {
            id: "admin",
            label: isModerator && !isAdmin ? "Moderation" : "Admin",
            ...(isModerator && !isAdmin ? { labelHref: "/admin/moderation" } : {}),
            items: [
              ...(isAdmin
                ? [
                    { href: "/admin", label: "Admin panel", key: "admin" },
                    { href: "/admin/roadmap", label: "Roadmap", key: "admin-roadmap" },
                  ]
                : isModerator
                  ? [
                      { href: "/admin/roadmap", label: "Roadmap", key: "admin-roadmap" },
                      { href: "/admin/community-reports", label: "Community reports", key: "community-reports" },
                      { href: "/admin/moderation", label: "Member moderation", key: "member-moderation" },
                    ]
                  : []),
              ...(canManageKegs
                ? [{ href: "/kegs", label: "Kegs", key: "kegs" }]
                : []),
              ...(isDeveloper
                ? [{ href: "/admin/feature-rollout", label: "Feature rollout", key: "feature-rollout" }]
                : []),
            ],
          },
        ]
      : []),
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
  ];
  const defaults: MenuGroup[] = [
    { id: "brewing", label: "Brewing", items: primaryItems },
    ...groups,
  ];
  const activePreset = preferences?.presets.find((preset) => preset.id === preferences.activeId);
  const layout = mergeMenuLayout(activePreset?.layout ?? null, defaults);
  const editedPreset = editingPreset ? preferences?.presets.find((preset) => preset.id === editingPreset) : undefined;
  const displayedGroups: MenuGroup[] = activePreset
    ? visibleMenuGroups(layout, defaults)
    : defaults;

  async function savePreset(name: string, nextLayout: MenuLayout) {
    if (!preferences) return;
    const id = editingPreset ?? crypto.randomUUID();
    const preset = { id, name, layout: nextLayout };
    const presets = editingPreset
      ? preferences.presets.map((entry) => entry.id === id ? preset : entry)
      : [...preferences.presets, preset];
    if (await saveMenuPreferences({ version: 1, activeId: id, presets })) {
      setEditingPreset(undefined);
    }
  }

  function isActiveItem(item: { href: string; key: string }) {
    if (current === "admin" && isModerator && !isAdmin) {
      return pathname === item.href || pathname.startsWith(`${item.href}/`);
    }
    if (current === "brewery" && pathname.startsWith("/business")) {
      return item.href === (pathname.startsWith("/business/manage") ? "/business/manage" : "/business");
    }
    return item.key === current &&
      (pathname === item.href || pathname.startsWith(`${item.href}/`));
  }

  const menu = (
    <div ref={menuRef} className="relative inline-flex">
      <div className="flex items-center gap-2">
        <NotificationBell onOpen={() => setMenuOpen(false)} />
        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label={menuOpen ? t("Close navigation menu") : t("Open navigation menu")}
          aria-expanded={menuOpen}
          aria-controls="navigation-menu"
          className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg flex items-center justify-center"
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
      </div>

      {menuOpen && menuPosition && createPortal(
        <div
          id="navigation-menu"
          ref={dropdownRef}
          className="
            absolute
            bg-black/90 backdrop-blur-md
            border border-white/20
            rounded-lg shadow-xl
            p-3 sm:p-4
            text-left text-white
            z-[70]
            w-80
          "
          data-menu-dropdown
          style={{ top: menuPosition.top, right: menuPosition.right, maxWidth: menuPosition.maxWidth }}
        >
          <div>
            {displayedGroups.map((group, index) => {
              const expanded = group.id === "brewing" || expandedGroups.includes(group.id);
              const groupLabel = group.id.startsWith("custom-") ? group.label : t(group.label);
              const containsCurrentItem =
                group.items.some(isActiveItem) ||
                Boolean(group.labelHref && pathname.startsWith("/admin"));
              return (
                <section
                  key={group.id}
                  className="border-b border-white/10 py-1 last:border-b-0"
                >
                  <div className="flex items-center gap-2">
                    {group.id === "brewing" ? (
                      <h2 className="min-w-0 flex-1 px-3 text-xs font-semibold text-zinc-400">{groupLabel}</h2>
                    ) : group.labelHref ? (
                      <div className="flex min-h-10 min-w-0 flex-1 items-center rounded-md hover:bg-white/5">
                        <Link
                          href={group.labelHref}
                          onClick={() => setMenuOpen(false)}
                          aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                          className={`flex min-h-10 flex-1 items-center rounded-md px-3 py-2 text-sm font-medium transition-colors hover:text-green-300 ${
                            containsCurrentItem ? "text-green-300" : "text-white/80"
                          }`}
                        >
                          {groupLabel}
                        </Link>
                        <button
                          type="button"
                          aria-label={pathname.startsWith("/admin")
                            ? `${expanded ? "Collapse" : "Expand"} ${group.label} menu`
                            : t(`${expanded ? "Collapse" : "Expand"} {group} menu`).replace(
                                "{group}",
                                groupLabel
                              )}
                          aria-expanded={expanded}
                          onClick={() => setExpandedGroups((previous) =>
                            expanded
                              ? previous.filter((id) => id !== group.id)
                              : [group.id]
                          )}
                          className="flex min-h-10 min-w-11 items-center justify-center rounded-md px-3 text-sm text-white/50 transition-colors hover:text-white"
                        >
                          <span aria-hidden="true">{expanded ? "−" : "+"}</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpandedGroups((previous) =>
                          expanded
                            ? previous.filter((id) => id !== group.id)
                            : [group.id]
                        )}
                        className={`flex min-h-10 min-w-0 flex-1 items-center justify-between rounded-md px-3 py-2 text-left text-sm font-medium transition-colors hover:bg-white/5 ${
                          containsCurrentItem ? "text-green-300" : "text-white/80"
                        }`}
                      >
                        {groupLabel}
                        <span aria-hidden="true" className="ml-3 text-sm text-white/50">
                          {expanded ? "−" : "+"}
                        </span>
                      </button>
                    )}
                    {index === 0 && hasPremiumAccess === true && (
                      <Link
                        href="/menu-customization"
                        onClick={() => setMenuOpen(false)}
                        aria-label={t("Edit menu")}
                        className="inline-flex min-h-8 shrink-0 items-center rounded border border-white/20 px-2 py-1 text-xs text-white/70 hover:bg-white/10"
                      >
                        {t("Edit")}
                      </Link>
                    )}
                  </div>
                  {expanded && (
                    <nav aria-label={t("{group} navigation").replace("{group}", groupLabel)}
                      className={group.id === "brewing" ? "flex flex-col pb-1" : "pb-1 pl-3"}>
                      {group.items.map((item) => (
                        <Link
                          key={item.href}
                          href={
                            item.key === "messages"
                              ? (() => {
                                  const currentReturnTo =
                                    pathname === "/community/messages"
                                      ? searchParams.get("return_to")
                                      : `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ""}`;
                                  return currentReturnTo
                                    ? `${item.href}?return_to=${encodeURIComponent(currentReturnTo)}`
                                    : item.href;
                                })()
                              : item.href
                          }
                          onClick={() => setMenuOpen(false)}
                          aria-current={isActiveItem(item) ? "page" : undefined}
                          className={`flex min-h-10 items-center rounded-md border-l-2 px-3 py-2 text-sm transition-colors hover:bg-white/5 hover:text-green-300 ${group.id === "brewing" ? "font-medium" : ""} ${
                            isActiveItem(item)
                              ? "border-green-400 bg-white/5 text-green-300"
                              : "border-transparent text-white/90"
                          }`}
                        >
                          {pathname.startsWith("/admin") ? item.label : t(item.label)}
                        </Link>
                      ))}
                    </nav>
                  )}
                </section>
              );
            })}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
            <Link
              href="/download-app"
              onClick={() => setMenuOpen(false)}
              className="hidden min-h-10 items-center rounded-md px-3 py-2 text-sm text-white/80 hover:bg-white/5 hover:text-green-300 sm:flex"
            >
              {t("Download desktop app")}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="min-h-10 rounded-md px-3 py-2 text-sm text-white/80 hover:bg-white/5 hover:text-green-300"
            >
              {t("Log out")}
            </button>
          </div>

        </div>,
        document.body
      )}
    </div>
  );

  if (!editorPage) return menu;

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className={`relative mx-auto w-full rounded-xl border border-white/10 bg-black/60 p-4 pt-16 backdrop-blur-md sm:p-8 sm:pt-16 ${editingPreset !== undefined ? "max-w-5xl" : "max-w-3xl"}`}>
        <div className="absolute left-4 top-3 z-20"><BackButton /></div>
        <div className="absolute right-4 top-3 z-20">{menu}</div>
        <PageHeading
          title={t("Edit menu")}
          subtitle={t("Choose what appears in your menu and organize it your way.")}
        />
        <div className={`mx-auto ${editingPreset !== undefined ? "max-w-4xl" : "max-w-xl"}`}>
            {editingPreset !== undefined && preferences ? (
              <MenuCustomizer
                key={editingPreset ?? "new"}
                initialLayout={editedPreset ? mergeMenuLayout(editedPreset.layout, defaults) : layout}
                initialName={editedPreset?.name ?? ""}
                defaults={defaults}
                saving={savingPreferences}
                onSave={savePreset}
                onCancel={() => setEditingPreset(undefined)}
              />
            ) : (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-6 text-center sm:px-8 sm:py-8">
              {preferences ? (
                <>
                  <div className="space-y-3">
                    <span id="menu-preset-heading" className="block text-lg font-semibold text-white">{t("Browse your menu overlay presets")}</span>
                    <span className="block text-sm text-white/60">{t("You can save up to three custom menu presets.")}</span>
                    {preferences.presets.length > 0 && (
                    <div role="group" aria-labelledby="menu-preset-heading" className="flex flex-wrap justify-center gap-2">
                      {[{ id: "", name: t("Default menu") }, ...preferences.presets].map((preset) => {
                        const selected = (preferences.activeId ?? "") === preset.id;
                        return (
                          <button key={preset.id || "default"} type="button" aria-pressed={selected} disabled={savingPreferences}
                            onClick={() => {
                              setConfirmDeletePreset(false);
                              if (!selected) void saveMenuPreferences({ ...preferences, activeId: preset.id || null });
                            }}
                            className={`min-h-10 max-w-full break-words rounded-lg border px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${selected ? "border-green-400/60 bg-green-700 text-white" : "border-white/20 bg-white/5 text-white/80 hover:bg-white/10"}`}>
                            {preset.name}
                          </button>
                        );
                      })}
                    </div>
                    )}
                  </div>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {activePreset ? (
                      <>
                        <button type="button" disabled={savingPreferences} onClick={() => setEditingPreset(activePreset.id)}
                          className="min-h-11 rounded-lg bg-green-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-green-600 disabled:opacity-40">
                          {t("Edit preset")}
                        </button>
                        <button type="button" disabled={savingPreferences} onClick={() => setConfirmDeletePreset(true)}
                          className="min-h-11 rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white/85 transition hover:bg-white/10 disabled:opacity-40">
                          {t("Delete preset")}
                        </button>
                      </>
                    ) : null}
                    <button type="button" disabled={savingPreferences || preferences.presets.length >= MAX_MENU_PRESETS}
                      onClick={() => setEditingPreset(null)}
                      className={activePreset
                        ? "min-h-11 rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white/85 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                        : "min-h-11 rounded-lg bg-green-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-40"}>
                      {activePreset ? t("New preset") : t("Customize menu")}
                    </button>
                  </div>
                  {confirmDeletePreset && activePreset && (
                    <div className="mt-5 space-y-3 rounded-lg border border-red-300/20 bg-red-950/20 p-4 text-sm">
                      <p>{t("Delete this preset? The default menu will be used.")}</p>
                      <div className="flex justify-center gap-2">
                        <button type="button" disabled={savingPreferences}
                          onClick={async () => {
                            if (await saveMenuPreferences({
                              ...preferences, activeId: null,
                              presets: preferences.presets.filter((entry) => entry.id !== activePreset.id),
                            })) setConfirmDeletePreset(false);
                          }}
                          className="min-h-10 rounded-lg border border-red-300/40 px-4 py-2 text-red-200 hover:bg-red-900/30 disabled:opacity-40">
                          {t("Delete preset")}
                        </button>
                        <button type="button" disabled={savingPreferences} onClick={() => setConfirmDeletePreset(false)}
                          className="min-h-10 rounded-lg border border-white/20 px-4 py-2 hover:bg-white/10">{t("Cancel")}</button>
                      </div>
                    </div>
                  )}
                </>
              ) : preferenceError ? (
                <button type="button" onClick={() => setLoadVersion((version) => version + 1)}
                  className="text-sm text-green-200 underline">{t("Retry")}</button>
              ) : (
                <p className="text-sm text-white/60">{t("Loading menu presets…")}</p>
              )}
            </div>
            )}
            {preferenceError && (
              <p role="alert" className={`mt-3 text-sm text-red-300 ${editingPreset === undefined ? "text-center" : ""}`}>{t(preferenceError)}</p>
            )}
          </div>
      </div>
    </main>
  );
}
