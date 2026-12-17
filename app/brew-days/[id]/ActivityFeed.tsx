"use client";

import Image from "next/image";
import { useTranslation } from "@/lib/i18n/useTranslation";
import type { Activity, ActivityType } from "./brewDayRoomShared";
import { Avatar } from "./BrewCrew";
import { timerLabel } from "./SharedTimer";

const ICONS: Record<ActivityType, string> = {
  note: "📝",
  tasting_note: "👅",
  measurement: "📏",
  photo: "📸",
  step: "✅",
  timer: "⏱️",
};

export function describeActivity(
  activity: Activity,
  stepTitle: (stepId: string) => string,
  t: (key: string) => string
) {
  switch (activity.activity_type) {
    case "step":
      return t("completed {step}").replace("{step}", () => stepTitle(activity.content));
    case "timer": {
      const [timerId = "custom", minutes = ""] = activity.content.split(":");
      return t("started the {timer} timer ({minutes} min)")
        .replace("{timer}", () => timerLabel(timerId, t))
        .replace("{minutes}", minutes);
    }
    case "photo": return t("shared a photo");
    case "measurement": return t("logged a measurement");
    case "tasting_note": return t("added a tasting note");
    default: return t("posted a note");
  }
}

export default function ActivityFeed({
  activities,
  stepTitle,
  freshIds,
}: {
  activities: Activity[];
  stepTitle: (stepId: string) => string;
  freshIds: Set<string>;
}) {
  const { t, language } = useTranslation();
  const localizer = language === "nb" ? "nb-NO" : "en-GB";

  return (
    <section aria-labelledby="feed-heading" className="rounded-xl border border-white/10 bg-black/60 p-4 backdrop-blur-md sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="feed-heading" className="text-sm font-semibold uppercase tracking-widest text-green-300">
          {t("Brew Day feed")}
        </h2>
        <span className="text-xs text-white/45">{t("Syncs live")}</span>
      </div>
      {activities.length === 0 ? (
        <p className="rounded-lg border border-dashed border-white/15 p-6 text-center text-sm text-white/55">
          {t("No updates yet. Be the first to say cheers! 🍻")}
        </p>
      ) : (
        <ol className="space-y-3" aria-live="polite">
          {activities.map((activity) => {
            const milestone = activity.activity_type === "step" || activity.activity_type === "timer";
            const textContent = !milestone && activity.activity_type !== "photo" ? activity.content : "";
            return (
              <li
                key={activity.id}
                className={`flex gap-3 rounded-lg border p-3 ${freshIds.has(activity.id) ? "brew-day-toast" : ""} ${
                  activity.activity_type === "step"
                    ? "border-green-400/25 bg-green-900/15"
                    : activity.activity_type === "timer"
                      ? "border-sky-300/20 bg-sky-900/10"
                      : "border-white/10 bg-white/5"
                }`}
              >
                <Avatar src={activity.avatar_url} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span aria-hidden="true">{ICONS[activity.activity_type]} </span>
                    <strong className="text-white">{activity.username}</strong>{" "}
                    <span className="text-white/70">{describeActivity(activity, stepTitle, t)}</span>
                    <span className="ml-2 text-xs text-white/40">
                      {new Date(activity.created_at).toLocaleTimeString(localizer, { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </p>
                  {textContent && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-white/85">{textContent}</p>
                  )}
                  {activity.image_url && (
                    <Image
                      src={activity.image_url}
                      alt={activity.content || t("Shared Brew Day photo")}
                      width={1000}
                      height={750}
                      unoptimized
                      className="mt-3 max-h-[28rem] w-auto max-w-full rounded-lg object-contain"
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
