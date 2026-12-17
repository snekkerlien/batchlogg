"use client";

import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import {
  ADMIN_MILESTONE_METRICS,
} from "@/lib/admin/milestones";
import type {
  AdminMilestoneMetricKey,
  AdminMilestoneMetricValues,
} from "@/lib/admin/milestones";

type Goal = {
  id: string;
  title: string;
  metric_key: AdminMilestoneMetricKey;
  target_value: number | string;
  fulfilled_value: number | string | null;
  fulfilled_at: string | null;
  created_at: string;
};

type Notification = {
  id: string;
  goal_id: string;
  goal_title: string;
  metric_key: AdminMilestoneMetricKey;
  target_value: number | string;
  fulfilled_value: number | string;
  created_at: string;
  read_at: string | null;
};

type MilestoneData = {
  metrics: AdminMilestoneMetricValues;
  goals: Goal[];
  notifications: Notification[];
  unreadCount: number;
};

async function responseError(response: Response) {
  const result = await response.json().catch(() => ({}));
  return typeof result.error === "string" ? result.error : "Could not update milestones";
}

function formatMetric(value: number, unit: string) {
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

export default function AdminMilestones() {
  const [data, setData] = useState<MilestoneData | null>(null);
  const [title, setTitle] = useState("");
  const [metricKey, setMetricKey] = useState<AdminMilestoneMetricKey>(
    ADMIN_MILESTONE_METRICS[0].key
  );
  const [targetValue, setTargetValue] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteGoalId, setDeleteGoalId] = useState<string | null>(null);

  const loadData = useCallback(async (evaluate = false) => {
    const fetchData = async () => {
      const response = await fetch("/api/admin/milestones", {
        cache: "no-store",
        credentials: "include",
      });
      if (!response.ok) throw new Error(await responseError(response));
      return response.json() as Promise<MilestoneData>;
    };

    try {
      setError("");
      const initialData = await fetchData();
      setData(initialData);
      if (evaluate) {
        const evaluateResponse = await fetch("/api/admin/milestones/evaluate", {
          method: "POST",
          credentials: "include",
        });
        if (!evaluateResponse.ok) throw new Error(await responseError(evaluateResponse));
        setData(await fetchData());
      }
    } catch (loadError) {
      console.error("Could not load admin milestones", loadError);
      setError(loadError instanceof Error ? loadError.message : "Could not load milestones");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(true);
    const intervalId = window.setInterval(() => {
      void loadData(true);
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, [loadData]);

  async function createGoal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/milestones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: title.trim(),
          metricKey,
          targetValue: Number(targetValue),
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      setTitle("");
      setTargetValue("");
      await loadData(true);
    } catch (createError) {
      console.error("Could not create admin milestone", createError);
      setError(createError instanceof Error ? createError.message : "Could not create milestone");
    } finally {
      setBusy(false);
    }
  }

  async function deleteGoal() {
    if (!deleteGoalId) return false;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/milestones/${encodeURIComponent(deleteGoalId)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) throw new Error(await responseError(response));
      setDeleteGoalId(null);
      await loadData();
      return true;
    } catch (deleteError) {
      console.error("Could not delete admin milestone", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete milestone");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function markNotificationsRead(ids: string[]) {
    if (!ids.length) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/milestones/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      await loadData();
    } catch (readError) {
      console.error("Could not mark milestone notifications as read", readError);
      setError(readError instanceof Error ? readError.message : "Could not update notifications");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="admin-milestones-heading"
      className="mb-8 rounded-xl border border-amber-300/20 bg-amber-950/15 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="admin-milestones-heading" className="text-xl font-bold text-amber-100">
            Milestones
          </h2>
          <p className="mt-1 text-sm text-white/65">
            Set goals and get an in-app notification when a goal is reached.
          </p>
        </div>
        {Boolean(data?.unreadCount) && (
          <span className="rounded-full bg-amber-300/15 px-3 py-1 text-sm font-semibold text-amber-100">
            {data?.unreadCount} new
          </span>
        )}
      </div>

      {error && <p role="alert" className="mt-4 text-sm text-red-200">{error}</p>}

      {data?.notifications.some((notification) => !notification.read_at) && (
        <div className="mt-4 rounded-lg border border-amber-300/20 bg-black/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-amber-100">Goal notifications</h3>
            <button
              type="button"
              onClick={() => void markNotificationsRead(
                data.notifications.filter((notification) => !notification.read_at).map((notification) => notification.id)
              )}
              disabled={busy}
              className="text-xs font-semibold text-amber-100 underline disabled:opacity-50"
            >
              Mark all read
            </button>
          </div>
          <ul className="mt-2 space-y-2">
            {data.notifications.filter((notification) => !notification.read_at).map((notification) => (
              <li key={notification.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  Goal reached: <strong>{notification.goal_title}</strong>
                  {" "}({formatMetric(
                    Number(notification.fulfilled_value),
                    ADMIN_MILESTONE_METRICS.find((metric) => metric.key === notification.metric_key)?.unit ?? ""
                  )})
                </span>
                <button
                  type="button"
                  onClick={() => void markNotificationsRead([notification.id])}
                  disabled={busy}
                  className="text-xs text-white/70 underline disabled:opacity-50"
                >
                  Mark read
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={createGoal} className="mt-5 grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_8rem_auto]">
        <label className="text-sm text-white/75">
          <span className="mb-1 block">Milestone name</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            required
            placeholder="100 active users"
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-white"
          />
        </label>
        <label className="text-sm text-white/75">
          <span className="mb-1 block">Measure</span>
          <select
            value={metricKey}
            onChange={(event) => {
              const nextMetricKey = event.target.value;
              if (ADMIN_MILESTONE_METRICS.some((metric) => metric.key === nextMetricKey)) {
                setMetricKey(nextMetricKey as AdminMilestoneMetricKey);
              }
            }}
            className="w-full rounded-lg border border-white/15 bg-zinc-900 px-3 py-2 text-white"
          >
            {ADMIN_MILESTONE_METRICS.map((metric) => (
              <option key={metric.key} value={metric.key}>{metric.label}</option>
            ))}
          </select>
        </label>
        <label className="text-sm text-white/75">
          <span className="mb-1 block">Target</span>
          <input
            type="number"
            min="0.1"
            step="any"
            value={targetValue}
            onChange={(event) => setTargetValue(event.target.value)}
            required
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-white"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !title.trim() || !targetValue}
          className="self-end rounded-lg border border-amber-300/20 bg-amber-700/70 px-4 py-2 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
        >
          Add goal
        </button>
      </form>

      {loading ? (
        <p role="status" className="mt-5 text-sm text-white/60">Loading milestones…</p>
      ) : (
        <ul className="mt-5 grid gap-3 md:grid-cols-2">
          {(data?.goals ?? []).map((goal) => {
            const metric = ADMIN_MILESTONE_METRICS.find((item) => item.key === goal.metric_key);
            if (!metric || !data) return null;
            const current = data.metrics[goal.metric_key];
            const target = Number(goal.target_value);
            const progress = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
            return (
              <li key={goal.id} className="rounded-lg border border-white/10 bg-black/25 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-white">{goal.title}</h3>
                    <p className="mt-1 text-xs text-white/55">{metric.label}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteGoalId(goal.id)}
                    disabled={busy}
                    aria-label={`Delete ${goal.title}`}
                    className="text-xs text-red-200/80 underline disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
                <div className="mt-3 flex justify-between gap-3 text-sm">
                  <span className="text-white/75">{formatMetric(current, metric.unit)}</span>
                  <span className="text-white/55">Target {formatMetric(target, metric.unit)}</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${goal.title} progress`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                  className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"
                >
                  <div
                    className={`h-full rounded-full ${goal.fulfilled_at ? "bg-green-400" : "bg-amber-300"}`}
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className={`mt-2 text-xs ${goal.fulfilled_at ? "text-green-200" : "text-white/55"}`}>
                  {goal.fulfilled_at ? "Goal reached" : `${progress}% complete`}
                </p>
              </li>
            );
          })}
          {data?.goals.length === 0 && (
            <li className="text-sm text-white/55">No milestones yet. Add a goal above.</li>
          )}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(deleteGoalId)}
        title="Delete milestone?"
        message="This also removes its related notification history."
        confirmLabel="Delete milestone"
        onConfirm={deleteGoal}
        onCancel={() => setDeleteGoalId(null)}
      />
    </section>
  );
}
