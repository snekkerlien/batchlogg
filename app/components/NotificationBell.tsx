"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import NotificationRow, {
  achievementName,
  type AchievementNotification,
  type BatchReminderNotification,
  type ForumLikeNotification,
  type ForumReplyNotification,
  type Notification,
  type RefundNotification,
  type SocialNotification,
  notificationDate,
} from "@/app/components/NotificationRow";
import { showNavigationProgress } from "@/app/components/NavigationProgress";
import { tastingHref } from "@/lib/brewing/tastings";
import { forumTopicHref } from "@/lib/community/forumDraft";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { translateBatchError, translateCommunityError } from "@/lib/i18n/apiErrors";

const ICON = {
  "aria-hidden": true, width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
} as const;
const ICON_BUTTON = "flex h-9 w-9 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-wait disabled:opacity-50";

// Every page has its own bell, so what was loaded a moment ago is kept for the next page.
const FRESH_MS = 30_000;
let lastLoad: { userId: string; at: number; notifications: Notification[]; unreadCount: number } | null = null;

export default function NotificationBell({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearAllError, setClearAllError] = useState("");
  const [error, setError] = useState("");
  const [mobilePanelPosition, setMobilePanelPosition] = useState<{
    left: number;
    width: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const notificationButtonRef = useRef<HTMLButtonElement>(null);
  const seenAchievementIds = useRef<Set<string> | null>(null);
  const router = useRouter();

  const updateMobilePanelPosition = useCallback(() => {
    if (!window.matchMedia("(max-width: 767px)").matches) {
      setMobilePanelPosition(null);
      return;
    }

    const bounds = rootRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const margin = 12;
    const width = Math.min(400, window.innerWidth - margin * 2);
    const left = Math.max(
      margin,
      Math.min(bounds.right - width, window.innerWidth - width - margin)
    );

    setMobilePanelPosition({ left: left - bounds.left, width });
  }, []);

  const loadNotifications = useCallback(async (acceptRecent = false) => {
    const {
      data: { session },
      error: sessionError,
    } = await supabaseBrowser.auth.getSession();

    if (sessionError) throw sessionError;
    if (!session) {
      setNotifications([]);
      setUnreadCount(0);
      seenAchievementIds.current = null;
      lastLoad = null;
      return true;
    }
    if (lastLoad?.userId === session.user.id) {
      seenAchievementIds.current ??= new Set(lastLoad.notifications.filter((item) => item.kind === "achievement").map((item) => item.id));
      if (acceptRecent) {
        setNotifications(lastLoad.notifications);
        setUnreadCount(lastLoad.unreadCount);
        if (Date.now() - lastLoad.at < FRESH_MS) return true;
      }
    }

    const [forumResponse, batchResponse, socialResponse, achievementResponse, refundData] = await Promise.all([
      fetch("/api/community/notifications", {
        cache: "no-store",
        credentials: "include",
      }),
      fetch("/api/batch-reminders", {
        cache: "no-store",
        credentials: "include",
      }),
      fetch("/api/community/social-notifications", {
        cache: "no-store",
        credentials: "include",
      }),
      fetch("/api/community/achievement-notifications", {
        cache: "no-store",
        credentials: "include",
      }),
      fetch("/api/billing/refund-notifications", {
        cache: "no-store",
        credentials: "include",
      }).then(async (response): Promise<{ notifications: Omit<RefundNotification, "kind">[]; unreadCount: number }> => {
        if (!response.ok) throw new Error(`Refund notification request failed (${response.status})`);
        return response.json();
      }).catch((refundError) => {
        console.error("Could not load refund notifications", refundError);
        return null;
      }),
    ]);

    if (
      !forumResponse.ok ||
      !batchResponse.ok ||
      !socialResponse.ok ||
      !achievementResponse.ok
    ) {
      throw new Error(
        `Notification request failed (${forumResponse.status}, ${batchResponse.status}, ${socialResponse.status}, ${achievementResponse.status})`
      );
    }

    const [forumData, batchData, socialData, achievementData]: [
      { notifications: (ForumReplyNotification | ForumLikeNotification)[]; unreadCount: number },
      { reminders: Omit<BatchReminderNotification, "kind">[]; unreadCount: number },
      { notifications: Omit<SocialNotification, "kind">[]; unreadCount: number },
      { notifications: Omit<AchievementNotification, "kind">[]; unreadCount: number },
    ] = await Promise.all([
      forumResponse.json(),
      batchResponse.json(),
      socialResponse.json(),
      achievementResponse.json(),
    ]);
    const knownAchievementIds = seenAchievementIds.current;
    if (knownAchievementIds) {
      achievementData.notifications.forEach((notification) => {
        if (!knownAchievementIds.has(notification.id) && !notification.read_at) {
          toast.success(t("{name} unlocked!").replace("{name}", achievementName(notification.achievement_name, t)), { duration: 6000 });
        }
      });
    }
    seenAchievementIds.current = new Set([
      ...(knownAchievementIds ?? []),
      ...achievementData.notifications.map((notification) => notification.id),
    ]);
    const combined: Notification[] = [
      ...forumData.notifications,
      ...batchData.reminders.map((reminder) => ({
        ...reminder,
        kind: "batch_reminder" as const,
      })),
      ...socialData.notifications.map((notification) => ({
        ...notification,
        kind: "social" as const,
      })),
      ...achievementData.notifications.map((notification) => ({
        ...notification,
        kind: "achievement" as const,
      })),
      ...(refundData?.notifications ?? []).map((notification) => ({
        ...notification,
        kind: "refund" as const,
      })),
    ].sort((a, b) => {
      const aDate =
        a.kind === "batch_reminder" ? a.remind_at : a.created_at;
      const bDate =
        b.kind === "batch_reminder" ? b.remind_at : b.created_at;
      return new Date(bDate).getTime() - new Date(aDate).getTime();
    });

    const consolidated: Notification[] = [];
    const messageGroups = new Map<string, SocialNotification>();
    for (const notification of combined) {
      if (notification.kind !== "social" || notification.type !== "message") {
        consolidated.push(notification);
        continue;
      }

      const group = messageGroups.get(notification.actor_id);
      if (group) {
        group.notificationIds?.push(notification.id);
        group.messageCount = (group.messageCount ?? 1) + 1;
        if (!notification.read_at) {
          group.unreadMessageCount = (group.unreadMessageCount ?? 0) + 1;
          group.read_at = null;
        }
        continue;
      }

      const groupedNotification: SocialNotification = {
        ...notification,
        id: `message-thread:${notification.actor_id}`,
        notificationIds: [notification.id],
        messageCount: 1,
        unreadMessageCount: notification.read_at ? 0 : 1,
      };
      messageGroups.set(notification.actor_id, groupedNotification);
      consolidated.push(groupedNotification);
    }

    const unread = forumData.unreadCount +
      batchData.unreadCount +
      socialData.unreadCount +
      achievementData.unreadCount +
      (refundData?.unreadCount ?? 0);
    setNotifications(consolidated);
    setUnreadCount(unread);
    // Without the refunds it is not complete, so the next page tries again.
    lastLoad = refundData ? { userId: session.user.id, at: Date.now(), notifications: consolidated, unreadCount: unread } : null;
    return refundData !== null;
  }, [t]);

  useEffect(() => {
    let active = true;

    async function refresh(acceptRecent = false) {
      try {
        const refundLoaded = await loadNotifications(acceptRecent);
        if (active) setError(refundLoaded ? "" : t("Refund notifications could not be loaded."));
      } catch (loadError) {
        console.error("Could not load notifications", loadError);
        if (active) setError(t("Notifications could not be loaded."));
      }
    }

    void refresh(true);
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") void refresh();
    }
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    // Five requests each time, on every open page, so it can't be often.
    const refreshInterval = window.setInterval(refreshWhenVisible, 5 * 60_000);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearInterval(refreshInterval);
    };
  }, [loadNotifications, t]);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<typeof supabaseBrowser.channel> | null = null;

    async function subscribeToAchievementUnlocks() {
      const {
        data: { session },
        error: sessionError,
      } = await supabaseBrowser.auth.getSession();
      if (sessionError) throw sessionError;
      if (cancelled || !session) return;

      channel = supabaseBrowser
        .channel(`achievement-notifications:${session.user.id}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "achievement_notifications",
            filter: `recipient_id=eq.${session.user.id}`,
          },
          (payload) => {
            const notification = payload.new as Record<string, unknown>;
            if (
              typeof notification.id !== "string" ||
              typeof notification.achievement_name !== "string"
            ) {
              return;
            }
            const knownIds = seenAchievementIds.current ?? new Set<string>();
            if (knownIds.has(notification.id)) return;
            knownIds.add(notification.id);
            seenAchievementIds.current = knownIds;
            toast.success(t("{name} unlocked!").replace("{name}", achievementName(notification.achievement_name, t)), { duration: 6000 });
            void loadNotifications().catch((loadError) => {
              console.error(
                "Could not refresh notifications after achievement unlock",
                loadError
              );
            });
          }
        )
        .subscribe((status, subscribeError) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.error(
              "Could not subscribe to achievement notifications",
              subscribeError
            );
          }
        });
    }

    void subscribeToAchievementUnlocks().catch((subscribeError) => {
      console.error("Could not initialize achievement notifications", subscribeError);
    });
    return () => {
      cancelled = true;
      if (channel) void supabaseBrowser.removeChannel(channel);
    };
  }, [loadNotifications, t]);

  useEffect(() => {
    if (!open) return;

    updateMobilePanelPosition();
    window.addEventListener("resize", updateMobilePanelPosition);
    window.addEventListener("scroll", updateMobilePanelPosition, true);
    return () => {
      window.removeEventListener("resize", updateMobilePanelPosition);
      window.removeEventListener("scroll", updateMobilePanelPosition, true);
    };
  }, [open, updateMobilePanelPosition]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        rootRef.current &&
        event.target instanceof Node &&
        !rootRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        notificationButtonRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }

    onOpen();
    updateMobilePanelPosition();
    setOpen(true);
    setLoading(true);
    void loadNotifications()
      .then((refundLoaded) => setError(refundLoaded ? "" : t("Refund notifications could not be loaded.")))
      .catch((loadError) => {
        console.error("Could not refresh notifications", loadError);
        setError(t("Notifications could not be loaded."));
      })
      .finally(() => setLoading(false));
  }

  async function openNotification(notification: Notification) {
    if (!notification.read_at) {
      lastLoad = null;
      const endpoint =
        notification.kind === "forum_reply" || notification.kind === "forum_like"
          ? "/api/community/notifications"
          : notification.kind === "achievement"
            ? "/api/community/achievement-notifications"
            : notification.kind === "refund"
              ? "/api/billing/refund-notifications"
            : notification.kind === "batch_reminder"
              ? "/api/batch-reminders"
              : "/api/community/social-notifications";
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ids:
            notification.kind === "social" && notification.type === "message"
              ? notification.notificationIds ?? [notification.id]
              : [notification.id],
          ...(notification.kind !== "achievement" &&
            notification.kind !== "refund" &&
            notification.kind !== "social" &&
            notification.kind !== "batch_reminder" && {
              kind: notification.kind === "forum_like" ? "forum_like" : "forum_reply",
            }),
        }),
      });

      if (!response.ok) {
        console.error("Could not mark notification as read", response.status);
        setError(t("Could not mark this notification as read."));
        return;
      }

      setNotifications((current) =>
        current.map((item) =>
          item.kind === notification.kind && item.id === notification.id
            ? { ...item, read_at: new Date().toISOString() }
            : item
        )
      );
      const unreadNotifications =
        notification.kind === "social" && notification.type === "message"
          ? notification.unreadMessageCount ?? 1
          : 1;
      setUnreadCount((count) => Math.max(0, count - unreadNotifications));
    }

    setOpen(false);
    showNavigationProgress();
    if (notification.kind === "forum_reply" || notification.kind === "forum_like") {
      router.push(forumTopicHref(notification.topic_id));
    } else if (notification.kind === "batch_reminder") {
      router.push(
        notification.tasting
          ? tastingHref(notification.batch_id)
          : notification.kar_id
          ? `/kar/${notification.kar_id}#batch-reminders-content`
          : `/batch-history?batchId=${encodeURIComponent(notification.batch_id)}`
      );
    } else if (notification.kind === "achievement") {
      router.push("/my-account");
    } else if (notification.kind === "refund") {
      router.push("/premium#refund-status-heading");
    } else if (notification.type === "brew_day_invitation") {
      router.push(
        notification.target_id
          ? `/brew-days/${encodeURIComponent(notification.target_id)}`
          : "/brew-days"
      );
    } else {
      router.push(
        notification.type === "friend_request"
          ? "/community/friends"
          : `/community/messages?peer_id=${notification.actor_id}`
      );
    }
  }

  async function markAllAsRead() {
    lastLoad = null;
    setMarkingAllRead(true);
    setError("");
    try {
      const responses = await Promise.all([
        fetch("/api/community/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ all: true }),
        }),
        fetch("/api/batch-reminders", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ all: true }),
        }),
        fetch("/api/community/social-notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ all: true }),
        }),
        fetch("/api/community/achievement-notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ all: true }),
        }),
        fetch("/api/billing/refund-notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ all: true }),
        }),
      ]);

      const failedResponse = responses.find((response) => !response.ok);
      if (failedResponse) {
        const failure = await failedResponse.json().catch(() => ({}));
        throw new Error(
          failure.error || t("Could not mark all notifications read ({status})").replace("{status}", String(failedResponse.status))
        );
      }

      setNotifications((current) =>
        current.map((notification) => ({
          ...notification,
          read_at: notification.read_at || new Date().toISOString(),
        }))
      );
      setUnreadCount(0);
    } catch (markError) {
      console.error("Could not mark all notifications as read", markError);
      setError(
        markError instanceof Error
          ? markError.message
          : t("Could not mark all notifications as read.")
      );
      try {
        await loadNotifications();
      } catch (refreshError) {
        console.error("Could not refresh notifications after mark-all failure", refreshError);
      }
    } finally {
      setMarkingAllRead(false);
    }
  }

  async function clearAllNotifications() {
    lastLoad = null;
    setClearingAll(true);
    setClearAllError("");
    try {
      const responses = await Promise.all([
        fetch("/api/community/notifications", {
          method: "DELETE",
          credentials: "include",
        }),
        fetch("/api/batch-reminders?all=true", {
          method: "DELETE",
          credentials: "include",
        }),
        fetch("/api/community/social-notifications", {
          method: "DELETE",
          credentials: "include",
        }),
        fetch("/api/community/achievement-notifications", {
          method: "DELETE",
          credentials: "include",
        }),
        fetch("/api/billing/refund-notifications", {
          method: "DELETE",
          credentials: "include",
        }),
      ]);

      const failedResponse = responses.find((response) => !response.ok);
      if (failedResponse) {
        const failure = await failedResponse.json().catch(() => ({}));
        throw new Error(
          failure.error || t("Could not clear all notifications ({status})").replace("{status}", String(failedResponse.status))
        );
      }

      setNotifications([]);
      setUnreadCount(0);
      setError("");
      setConfirmClearAll(false);
      return true;
    } catch (clearError) {
      console.error("Could not clear all notifications", clearError);
      const message =
        clearError instanceof Error
          ? clearError.message
          : t("Could not clear all notifications.");
      setClearAllError(message);
      setError(message);
      try {
        await loadNotifications();
      } catch (refreshError) {
        console.error("Could not refresh notifications after clear failure", refreshError);
      }
      return false;
    } finally {
      setClearingAll(false);
    }
  }

  const shown = onlyUnread ? notifications.filter((notification) => !notification.read_at) : notifications;
  const today = new Date().toDateString();
  const groups = [
    { title: t("Today"), items: shown.filter((notification) => notificationDate(notification).toDateString() === today) },
    { title: t("Earlier"), items: shown.filter((notification) => notificationDate(notification).toDateString() !== today) },
  ].filter((group) => group.items.length > 0);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={notificationButtonRef}
        type="button"
        onClick={toggleOpen}
        aria-label={
          unreadCount > 0
            ? t("Notifications, {count} unread").replace("{count}", String(unreadCount))
            : t("Notifications")
        }
        aria-expanded={open}
        aria-controls="notification-panel"
        className="relative flex items-center justify-center rounded-lg border border-white/20 bg-white/10 px-3 py-2 hover:bg-white/20"
      >
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        {unreadCount > 0 && (
          <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-green-600 px-1 text-xs font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {error ? error : unreadCount === 0
          ? t("No unread notifications")
          : t(unreadCount === 1 ? "{count} unread notification" : "{count} unread notifications").replace("{count}", String(unreadCount))}
      </span>

      {open && (
        <section
          id="notification-panel"
          aria-label={t("Notifications")}
          role="region"
          className={`notification-panel absolute top-full z-[60] mt-2 ${mobilePanelPosition ? "" : "right-0 w-[min(25rem,calc(100vw-1.5rem))]"} overflow-hidden rounded-2xl border border-white/[0.12] bg-[rgb(10_10_10/0.96)] text-left text-white shadow-2xl backdrop-blur-lg`}
          style={mobilePanelPosition ? { left: mobilePanelPosition.left, width: mobilePanelPosition.width } : undefined}
        >
          <div className="flex items-center gap-2 px-4 pb-3 pt-4">
            <h2 className="text-lg font-bold">{t("Notifications")}</h2>
            {unreadCount > 0 && (
              <span className="rounded-full bg-green-500 px-2 py-0.5 text-xs font-bold tabular-nums">
                {t("{count} new").replace("{count}", String(unreadCount))}
              </span>
            )}
            {notifications.length > 0 && (
              <div className="ml-auto flex gap-1">
                {unreadCount > 0 && (
                  <button type="button" onClick={markAllAsRead} disabled={markingAllRead || clearingAll}
                    aria-label={markingAllRead ? t("Marking…") : t("Mark all as read")} title={t("Mark all as read")} className={ICON_BUTTON}>
                    <svg {...ICON}><path d="m2 13 4.5 4.5L15 8M11.5 16l1.5 1.5L22 8" /></svg>
                  </button>
                )}
                <button type="button" disabled={clearingAll || markingAllRead} aria-label={t("Clear all")} title={t("Clear all")}
                  onClick={() => {
                    setClearAllError("");
                    setConfirmClearAll(true);
                  }}
                  className={ICON_BUTTON}>
                  <svg {...ICON}><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" /></svg>
                </button>
              </div>
            )}
          </div>
          {notifications.length > 0 && (
            <div role="group" aria-label={t("Show")} className="mx-4 mb-2 grid grid-cols-2 rounded-lg bg-white/[0.06] p-1 text-sm font-semibold">
              {[false, true].map((unread) => (
                <button key={String(unread)} type="button" aria-pressed={onlyUnread === unread} onClick={() => setOnlyUnread(unread)}
                  className={`min-h-8 rounded-md transition-colors ${onlyUnread === unread ? "bg-white/15 text-white" : "text-white/60 hover:text-white"}`}>
                  {unread ? t("Unread") : t("All")}
                </button>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="mx-4 mb-2 rounded-lg border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">
              {translateCommunityError(translateBatchError(error, t), t)}
            </p>
          )}
          {loading && notifications.length === 0 ? (
            <div role="status" aria-label={t("Loading…")} className="space-y-4 px-4 pb-5 pt-2">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex animate-pulse gap-3">
                  <div className="h-10 w-10 shrink-0 rounded-full bg-white/10" />
                  <div className="flex-1 space-y-2 pt-1"><div className="h-3 w-2/3 rounded bg-white/10" /><div className="h-3 w-1/2 rounded bg-white/[0.06]" /></div>
                </div>
              ))}
            </div>
          ) : shown.length === 0 ? (
            !error && (
              <div className="px-6 pb-9 pt-5 text-center">
                <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-green-400/10 text-green-300">
                  <svg {...ICON} width="26" height="26"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
                </span>
                <p className="font-semibold">{t("You’re all caught up.")}</p>
                <p className="mt-1 text-sm text-white/55">{t("Reminders, replies and messages show up here.")}</p>
              </div>
            )
          ) : (
            <div className="max-h-[min(30rem,65dvh)] overflow-y-auto overscroll-contain px-2 pb-2">
              {groups.map((group) => (
                <div key={group.title}>
                  <h3 className="px-2 pb-1 pt-2 text-xs font-semibold text-white/50">{group.title}</h3>
                  <ul>
                    {group.items.map((notification) => (
                      <li key={`${notification.kind}:${notification.id}`}>
                        <NotificationRow notification={notification} onOpen={() => void openNotification(notification)} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <ConfirmDialog
        open={confirmClearAll}
        title={t("Clear all notifications?")}
        message={
          translateCommunityError(translateBatchError(clearAllError, t), t) ||
          t("This removes your forum notifications and due batch reminders. Future scheduled batch reminders will remain.")
        }
        confirmLabel={clearingAll ? t("Clearing…") : t("Clear all")}
        onConfirm={clearAllNotifications}
        onCancel={() => {
          if (!clearingAll) {
            setConfirmClearAll(false);
            setClearAllError("");
          }
        }}
      />
    </div>
  );
}
