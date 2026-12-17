"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import PublicMentionText from "@/app/components/PublicMentionText";
import { forumTopicHref } from "@/lib/community/forumDraft";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { translateBatchError, translateCommunityError } from "@/lib/i18n/apiErrors";
import { REFUND_STATUS_LABELS, type RefundRequestStatus } from "@/lib/billing/refundStatus";
import {
  COMMUNITY_ACHIEVEMENT_TIERS,
  RATING_ACHIEVEMENT_TIERS,
} from "@/lib/community/achievementTiers";

interface ForumReplyNotification {
  kind: "forum_reply";
  id: string;
  topic_id: string;
  created_at: string;
  read_at: string | null;
  topic_title: string;
  reply_body: string;
  reply_author: string;
}

interface ForumLikeNotification {
  kind: "forum_like";
  id: string;
  topic_id: string;
  target_type: "topic" | "reply";
  created_at: string;
  read_at: string | null;
  topic_title: string;
  actor_name: string;
}

interface BatchReminderNotification {
  kind: "batch_reminder";
  id: string;
  batch_id: string;
  kar_id: string | null;
  type: "manual" | "sg_check";
  message: string;
  remind_at: string;
  created_at: string;
  read_at: string | null;
  batch_name: string;
}

interface SocialNotification {
  kind: "social";
  id: string;
  actor_id: string;
  type: "friend_request" | "message" | "brew_day_invitation";
  message_id: string | null;
  target_id: string | null;
  created_at: string;
  read_at: string | null;
  actor_name: string;
  body: string;
  notificationIds?: string[];
  messageCount?: number;
  unreadMessageCount?: number;
}

interface AchievementNotification {
  kind: "achievement";
  id: string;
  achievement_name: string;
  category: string;
  goal: number;
  created_at: string;
  read_at: string | null;
}

interface RefundNotification {
  kind: "refund";
  id: string;
  status: RefundRequestStatus;
  created_at: string;
  read_at: string | null;
}

type Notification =
  | ForumReplyNotification
  | ForumLikeNotification
  | BatchReminderNotification
  | AchievementNotification
  | SocialNotification
  | RefundNotification;

function achievementName(name: string, t: (key: string) => string) {
  const known = [...COMMUNITY_ACHIEVEMENT_TIERS, ...RATING_ACHIEVEMENT_TIERS]
    .some(([tierName]) => tierName === name);
  return known ? t(name) : name;
}

function achievementCategory(category: string, t: (key: string) => string) {
  return category === "Community" || category === "Ratings" ? t(category) : category;
}

export default function NotificationBell({ onOpen }: { onOpen: () => void }) {
  const { t, language } = useTranslation();
  const [open, setOpen] = useState(false);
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
    const width = Math.min(352, window.innerWidth - margin * 2);
    const left = Math.max(
      margin,
      Math.min(bounds.right - width, window.innerWidth - width - margin)
    );

    setMobilePanelPosition({ left: left - bounds.left, width });
  }, []);

  const loadNotifications = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabaseBrowser.auth.getSession();

    if (sessionError) throw sessionError;
    if (!session) {
      setNotifications([]);
      setUnreadCount(0);
      seenAchievementIds.current = null;
      return true;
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

    setNotifications(consolidated);
    setUnreadCount(
      forumData.unreadCount +
        batchData.unreadCount +
        socialData.unreadCount +
        achievementData.unreadCount +
        (refundData?.unreadCount ?? 0)
    );
    return refundData !== null;
  }, [t]);

  useEffect(() => {
    let active = true;

    async function refresh() {
      try {
        const refundLoaded = await loadNotifications();
        if (active) setError(refundLoaded ? "" : t("Refund notifications could not be loaded."));
      } catch (loadError) {
        console.error("Could not load notifications", loadError);
        if (active) setError(t("Notifications could not be loaded."));
      }
    }

    refresh();
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const refreshInterval = window.setInterval(refreshWhenVisible, 60_000);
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
    if (notification.kind === "forum_reply" || notification.kind === "forum_like") {
      router.push(forumTopicHref(notification.topic_id));
    } else if (notification.kind === "batch_reminder") {
      router.push(
        notification.kar_id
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
          className={`absolute top-full z-[60] mt-2 ${mobilePanelPosition ? "" : "right-0 w-[min(22rem,calc(100vw-2rem))]"} rounded-xl border border-white/20 bg-zinc-950/95 p-3 text-left shadow-2xl backdrop-blur-md`}
          style={
            mobilePanelPosition
              ? {
                  left: mobilePanelPosition.left,
                  width: mobilePanelPosition.width,
                }
              : undefined
          }
        >
          <div className="mb-2 flex items-center justify-between border-b border-white/10 px-1 pb-2">
            <h2 className="font-semibold">{t("Notifications")}</h2>
            {notifications.length > 0 && (
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <>
                    <span className="text-xs text-green-300">{t("{count} unread").replace("{count}", String(unreadCount))}</span>
                    <button
                      type="button"
                      onClick={markAllAsRead}
                      disabled={markingAllRead || clearingAll}
                      className="text-xs text-white/70 underline decoration-white/30 underline-offset-2 hover:text-white disabled:cursor-wait disabled:opacity-50"
                    >
                      {markingAllRead ? t("Marking…") : t("Mark all as read")}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setClearAllError("");
                    setConfirmClearAll(true);
                  }}
                  disabled={clearingAll || markingAllRead}
                  className="text-xs text-red-300 underline decoration-red-300/40 underline-offset-2 hover:text-red-200 disabled:cursor-wait disabled:opacity-50"
                >
                  {t("Clear all")}
                </button>
              </div>
            )}
          </div>
          {error && (
            <p role="alert" className="px-2 py-3 text-sm text-amber-300">
              {translateCommunityError(translateBatchError(error, t), t)}
            </p>
          )}
          {loading && notifications.length === 0 ? (
            <p className="px-2 py-4 text-sm text-white/60">{t("Loading…")}</p>
          ) : notifications.length === 0 && error ? null : notifications.length === 0 ? (
            <p className="px-2 py-4 text-sm text-white/60">
              {t("You’re all caught up.")}
            </p>
          ) : (
            <ul className="max-h-96 space-y-1 overflow-y-auto">
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
                    type="button"
                    onClick={() => openNotification(notification)}
                    className={`w-full rounded-lg p-3 text-left hover:bg-white/10 ${
                      notification.read_at ? "" : "bg-white/5"
                    }`}
                  >
                    <span className="sr-only">
                      {notification.read_at ? t("Read notification. ") : t("Unread notification. ")}
                    </span>
                    {notification.kind === "forum_reply" ? (
                      <>
                        <span className="block text-sm font-semibold text-green-300">
                          {t("{author} replied to your discussion").replace("{author}", notification.reply_author)}
                        </span>
                        <span className="mt-1 block truncate text-sm font-medium">
                          {notification.topic_title}
                        </span>
                        <span className="mt-1 line-clamp-3 block break-words text-sm text-white/70">
                          <PublicMentionText text={notification.reply_body} compactMentions />
                        </span>
                        <span className="mt-2 block text-xs text-white/45">
                          {new Date(notification.created_at).toLocaleString(
                            language === "nb" ? "nb-NO" : "en-GB",
                            { dateStyle: "medium", timeStyle: "short" }
                          )}
                        </span>
                      </>
                    ) : notification.kind === "forum_like" ? (
                      <>
                        <span className="block text-sm font-semibold text-green-300">
                          {t(notification.target_type === "topic" ? "{actor} liked your discussion" : "{actor} liked your reply").replace("{actor}", notification.actor_name)}
                        </span>
                        <span className="mt-1 block truncate text-sm font-medium">
                          {notification.topic_title}
                        </span>
                        <span className="mt-2 block text-xs text-white/45">
                          {new Date(notification.created_at).toLocaleString(
                            language === "nb" ? "nb-NO" : "en-GB",
                            { dateStyle: "medium", timeStyle: "short" }
                          )}
                        </span>
                      </>
                    ) : notification.kind === "batch_reminder" ? (
                      <>
                        <span className="block text-sm font-semibold text-green-300">
                          {notification.type === "sg_check"
                            ? t("Gravity check reminder")
                            : t("Batch reminder")}
                        </span>
                        <span className="mt-1 block truncate text-sm font-medium">
                          {notification.batch_name}
                        </span>
                        <span className="mt-1 block text-sm text-white/70">
                          {notification.message}
                        </span>
                        <span className="mt-2 block text-xs text-white/45">
                          {new Date(notification.remind_at).toLocaleString(
                            language === "nb" ? "nb-NO" : "en-GB",
                            { dateStyle: "medium", timeStyle: "short" }
                          )}
                        </span>
                      </>
                    ) : notification.kind === "achievement" ? (
                      <>
                        <span className="block text-sm font-semibold text-green-300">
                          {t("Achievement unlocked")}
                        </span>
                        <span className="mt-1 block truncate text-sm font-medium">
                          {achievementName(notification.achievement_name, t)}
                        </span>
                        <span className="mt-1 block text-sm text-white/70">
                          {t("{category} · goal reached: {goal}").replace("{category}", achievementCategory(notification.category, t)).replace("{goal}", String(notification.goal))}
                        </span>
                        <span className="mt-2 block text-xs text-white/45">
                          {new Date(notification.created_at).toLocaleString(
                            language === "nb" ? "nb-NO" : "en-GB",
                            { dateStyle: "medium", timeStyle: "short" }
                          )}
                        </span>
                      </>
                    ) : notification.kind === "refund" ? (
                      <>
                        <span className="block text-sm font-semibold text-green-300">
                          {t("Your refund request status changed")}
                        </span>
                        <span className="mt-1 block text-sm text-white/70">
                          {t(REFUND_STATUS_LABELS[notification.status])}
                        </span>
                        <span className="mt-2 block text-xs text-white/45">
                          {new Date(notification.created_at).toLocaleString(
                            language === "nb" ? "nb-NO" : "en-GB",
                            { dateStyle: "medium", timeStyle: "short" }
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="block text-sm font-semibold text-green-300">
                          {notification.type === "friend_request"
                            ? t("Friend request")
                            : notification.type === "brew_day_invitation"
                              ? t("Brew Day invitation")
                              : (notification.messageCount ?? 1) > 1
                                ? t("New messages")
                                : t("New message")}
                        </span>
                        <span className="mt-1 flex items-center gap-2 text-sm font-medium">
                          <span className="min-w-0 flex-1 truncate">{notification.actor_name}</span>
                          {notification.type === "message" &&
                            (notification.unreadMessageCount ?? 0) > 1 && (
                              <span className="shrink-0 rounded-full border border-green-300/25 bg-green-300/10 px-1.5 py-0.5 text-[10px] font-semibold text-green-100">
                                {t("{count} unread").replace("{count}", String(notification.unreadMessageCount))}
                              </span>
                            )}
                        </span>
                        {notification.body && (
                          <span className="mt-1 line-clamp-3 block break-words text-sm text-white/70">
                            <PublicMentionText text={notification.body} compactMentions />
                          </span>
                        )}
                        <span className="mt-2 block text-xs text-white/45">
                          {new Date(notification.created_at).toLocaleString(
                            language === "nb" ? "nb-NO" : "en-GB",
                            { dateStyle: "medium", timeStyle: "short" }
                          )}
                        </span>
                      </>
                    )}
                  </button>
                </li>
              ))}
            </ul>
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
