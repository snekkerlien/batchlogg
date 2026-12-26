"use client";

import PublicMentionText from "@/app/components/PublicMentionText";
import { REFUND_STATUS_LABELS, type RefundRequestStatus } from "@/lib/billing/refundStatus";
import { COMMUNITY_ACHIEVEMENT_TIERS, RATING_ACHIEVEMENT_TIERS } from "@/lib/community/achievementTiers";
import { useTranslation } from "@/lib/i18n/useTranslation";

export interface ForumReplyNotification {
  kind: "forum_reply";
  id: string;
  topic_id: string;
  created_at: string;
  read_at: string | null;
  topic_title: string;
  reply_body: string;
  reply_author: string;
}

export interface ForumLikeNotification {
  kind: "forum_like";
  id: string;
  topic_id: string;
  target_type: "topic" | "reply";
  created_at: string;
  read_at: string | null;
  topic_title: string;
  actor_name: string;
}

export interface BatchReminderNotification {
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
  /** Set to taste a finished batch. */
  tasting: boolean;
}

export interface SocialNotification {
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

export interface AchievementNotification {
  kind: "achievement";
  id: string;
  achievement_name: string;
  category: string;
  goal: number;
  created_at: string;
  read_at: string | null;
}

export interface RefundNotification {
  kind: "refund";
  id: string;
  status: RefundRequestStatus;
  created_at: string;
  read_at: string | null;
}

export type Notification =
  | ForumReplyNotification
  | ForumLikeNotification
  | BatchReminderNotification
  | AchievementNotification
  | SocialNotification
  | RefundNotification;

export function achievementName(name: string, t: (key: string) => string) {
  const known = [...COMMUNITY_ACHIEVEMENT_TIERS, ...RATING_ACHIEVEMENT_TIERS]
    .some(([tierName]) => tierName === name);
  return known ? t(name) : name;
}

function achievementCategory(category: string, t: (key: string) => string) {
  return category === "Community" || category === "Ratings" ? t(category) : category;
}

/** When it became relevant. A reminder is made long before it is due. */
export function notificationDate(notification: Notification) {
  return new Date(notification.kind === "batch_reminder" ? notification.remind_at : notification.created_at);
}

const LOOKS = {
  reply: { color: "bg-sky-400/15 text-sky-200", path: "M4 4h16v12h-9l-5 4v-4H4V4zM8 9h8M8 12h5" },
  like: { color: "bg-rose-400/15 text-rose-200", path: "M12 20s-8-4.5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.5 12 20 12 20z" },
  reminder: { color: "bg-amber-300/15 text-amber-100", path: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M4 3 2 5M20 3l2 2" },
  gravity: { color: "bg-amber-300/15 text-amber-100", path: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11zM9.5 15a2.5 2.5 0 0 0 2.5 2.5" },
  achievement: { color: "bg-yellow-300/15 text-yellow-100", path: "M7 4h10v5a5 5 0 0 1-10 0V4zM7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9.5 18h5" },
  refund: { color: "bg-white/10 text-white/80", path: "M4 9h11a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4" },
  friend: { color: "bg-green-400/15 text-green-200", path: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M18 8v6M15 11h6" },
  brewDay: { color: "bg-green-400/15 text-green-200", path: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4" },
  message: { color: "bg-violet-400/15 text-violet-200", path: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3.5 6.5 12 13l8.5-6.5" },
};

function describe(notification: Notification, t: (key: string) => string): {
  look: keyof typeof LOOKS; title: string; subject?: string; text?: string; count?: number;
} {
  switch (notification.kind) {
    case "forum_reply":
      return { look: "reply", title: t("{author} replied to your discussion").replace("{author}", () => notification.reply_author), subject: notification.topic_title, text: notification.reply_body };
    case "forum_like":
      return {
        look: "like",
        title: t(notification.target_type === "topic" ? "{actor} liked your discussion" : "{actor} liked your reply").replace("{actor}", () => notification.actor_name),
        subject: notification.topic_title,
      };
    case "batch_reminder":
      return {
        look: notification.type === "sg_check" ? "gravity" : "reminder",
        title: notification.type === "sg_check" ? t("Gravity check reminder") : t("Batch reminder"),
        subject: notification.batch_name,
        text: notification.message,
      };
    case "achievement":
      return {
        look: "achievement",
        title: t("Achievement unlocked"),
        subject: achievementName(notification.achievement_name, t),
        text: t("{category} · goal reached: {goal}").replace("{category}", achievementCategory(notification.category, t)).replace("{goal}", String(notification.goal)),
      };
    case "refund":
      return { look: "refund", title: t("Your refund request status changed"), text: t(REFUND_STATUS_LABELS[notification.status]) };
    case "social":
      if (notification.type === "friend_request") return { look: "friend", title: t("Friend request"), subject: notification.actor_name, text: notification.body };
      if (notification.type === "brew_day_invitation") return { look: "brewDay", title: t("Brew Day invitation"), subject: notification.actor_name, text: notification.body };
      return {
        look: "message",
        title: (notification.messageCount ?? 1) > 1 ? t("New messages") : t("New message"),
        subject: notification.actor_name,
        text: notification.body,
        count: notification.unreadMessageCount,
      };
  }
}

function timeText(date: Date, language: string) {
  const locale = language === "nb" ? "nb-NO" : "en-GB";
  const minutes = Math.round((date.getTime() - Date.now()) / 60_000);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  if (minutes > -1) return relative.format(0, "second");
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), "hour");
  if (minutes > -60 * 24 * 7) return relative.format(Math.round(minutes / 60 / 24), "day");
  return date.toLocaleDateString(locale, { day: "numeric", month: "short", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export default function NotificationRow({ notification, onOpen }: { notification: Notification; onOpen: () => void }) {
  const { t, language } = useTranslation();
  const { look, title, subject, text, count } = describe(notification, t);
  const date = notificationDate(notification);
  const unread = !notification.read_at;
  return (
    <button type="button" onClick={onOpen}
      className={`flex w-full gap-3 rounded-xl p-2 py-2.5 text-left transition-colors hover:bg-white/[0.08] ${unread ? "bg-white/[0.04]" : ""}`}>
      <span className="sr-only">{unread ? t("Unread notification. ") : t("Read notification. ")}</span>
      <span aria-hidden="true" className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${LOOKS[look].color} ${unread ? "" : "opacity-60"}`}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={LOOKS[look].path} /></svg>
        {unread && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[rgb(10_10_10)] bg-green-500" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className={`min-w-0 break-words text-sm leading-snug ${unread ? "font-semibold text-white" : "text-white/75"}`}>{title}</span>
          <time dateTime={date.toISOString()} title={date.toLocaleString(language === "nb" ? "nb-NO" : "en-GB", { dateStyle: "medium", timeStyle: "short" })}
            className="shrink-0 text-xs text-white/50">{timeText(date, language)}</time>
        </span>
        {subject && (
          <span className="mt-0.5 flex items-center gap-2 text-sm">
            <span className="min-w-0 truncate text-green-200">{subject}</span>
            {(count ?? 0) > 1 && <span className="shrink-0 rounded-full bg-white/10 px-1.5 text-xs font-semibold tabular-nums">{count}</span>}
          </span>
        )}
        {text && <span className="mt-0.5 line-clamp-2 block break-words text-sm leading-5 text-white/60"><PublicMentionText text={text} compactMentions /></span>}
      </span>
    </button>
  );
}
