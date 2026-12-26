"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { refreshWhileVisible } from "@/lib/refreshWhileVisible";

type ActivityType =
  | "shared_note"
  | "tasting_note"
  | "batch_note"
  | "photo"
  | "gravity_reading";

type Activity = {
  id: string;
  username: string;
  activity_type: ActivityType;
  content: string;
  created_at: string;
};

export default function BatchActivity({ batchId }: { batchId: string }) {
  const { t, language } = useTranslation();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [activityType, setActivityType] = useState<"shared_note" | "tasting_note">("shared_note");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [premiumRequired, setPremiumRequired] = useState(false);

  const loadActivities = useCallback(async () => {
    const response = await fetch(`/api/batches/${encodeURIComponent(batchId)}/activity`, {
      credentials: "include",
      cache: "no-store",
    });
    if (response.status === 403) {
      setPremiumRequired(true);
      return;
    }
    if (!response.ok) throw new Error(t("Could not load batch activity."));
    setPremiumRequired(false);
    const result: { activities?: Activity[] } = await response.json();
    setActivities(result.activities ?? []);
  }, [batchId, t]);

  useEffect(() => {
    let active = true;
    const refresh = async (initial: boolean) => {
      try {
        await loadActivities();
        if (active) setError("");
      } catch (loadError) {
        console.error("Could not load batch activity", loadError);
        if (active) setError(t("Could not load batch activity."));
      } finally {
        if (active && initial) setLoading(false);
      }
    };

    void refresh(true);
    const stopRefreshing = refreshWhileVisible(() => refresh(false), 30_000);
    return () => {
      active = false;
      stopRefreshing();
    };
  }, [loadActivities, t]);

  async function submitActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || saving) return;

    setSaving(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(`/api/batches/${encodeURIComponent(batchId)}/activity`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: activityType, content: trimmed }),
      });
      if (!response.ok) throw new Error(t("Could not post update."));
      const result: { activity?: Activity } = await response.json();
      const savedActivity = result.activity;
      if (!savedActivity) throw new Error(t("Could not post update."));
      setActivities((current) => [savedActivity, ...current].slice(0, 100));
      setContent("");
      setStatus(t("Update posted."));
    } catch (submitError) {
      console.error("Could not post batch activity", submitError);
      setError(t("Could not post update."));
    } finally {
      setSaving(false);
    }
  }

  function activityLabel(type: ActivityType) {
    switch (type) {
      case "shared_note":
        return t("Shared note");
      case "tasting_note":
        return t("Tasting note");
      case "batch_note":
        return t("Batch note");
      case "photo":
        return t("Photo added");
      case "gravity_reading":
        return t("Gravity reading");
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-white/10 bg-white/5 p-4">
      <h2 className="mb-2 text-lg font-semibold text-green-300">{t("Batch activity")}</h2>
      <p className="mb-4 text-sm text-white/60">
        {t("Share notes and tasting impressions with everyone collaborating on this batch.")}
      </p>
      <form onSubmit={submitActivity} className="mb-5 space-y-3">
        <label className="block text-sm">
          <span className="sr-only">{t("Activity type")}</span>
          <select
            value={activityType}
            onChange={(event) =>
              setActivityType(
                event.target.value === "tasting_note" ? "tasting_note" : "shared_note"
              )
            }
            className="w-full rounded-lg border border-white/20 bg-black/40 p-3"
          >
            <option value="shared_note">{t("Shared note")}</option>
            <option value="tasting_note">{t("Tasting note")}</option>
          </select>
        </label>
        <label className="block">
          <span className="sr-only">{t("Write an update")}</span>
          <textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={3}
            maxLength={2000}
            required
            placeholder={t("Write an update…")}
            className="w-full rounded-lg border border-white/20 bg-black/40 p-3"
          />
        </label>
        <button
          type="submit"
          disabled={saving || !content.trim()}
          className="rounded-lg border border-green-500 bg-green-700 px-4 py-2 font-semibold hover:bg-green-600 disabled:cursor-wait disabled:opacity-60"
        >
          {saving ? t("Saving…") : t("Post update")}
        </button>
      </form>

      {status && <p role="status" className="mb-3 text-sm text-green-200">{status}</p>}
      {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
      {premiumRequired ? (
        <p className="text-sm text-white/70">
          {t("Vessel collaboration is a Premium feature.")}{" "}
          <Link href="/premium" className="text-green-200 underline">
            {t("Explore Premium")}
          </Link>
        </p>
      ) : loading ? (
        <p className="text-sm text-white/60">{t("Loading batch activity…")}</p>
      ) : activities.length === 0 ? (
        <p className="text-sm text-white/60">{t("No activity yet.")}</p>
      ) : (
        <ol className="space-y-2">
          {activities.map((activity) => (
            <li
              key={activity.id}
              className="rounded-lg border border-white/10 bg-black/20 p-3"
            >
              <p className="text-xs text-white/50">
                {activity.username} ·{" "}
                {new Date(activity.created_at).toLocaleString(
                  language === "nb" ? "nb-NO" : "en-GB"
                )}
              </p>
              <p className="mt-2 text-sm font-medium text-green-200">
                {activityLabel(activity.activity_type)}
              </p>
              {activity.content && (
                <p className="mt-1 whitespace-pre-wrap text-sm text-white/80">
                  {activity.content}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
