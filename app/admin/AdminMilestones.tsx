"use client";

import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import {
  ADMIN_MILESTONE_METRICS,
} from "@/lib/admin/milestones";
import { refreshWhileVisible } from "@/lib/refreshWhileVisible";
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

async function fetchData() {
  const response = await fetch("/api/admin/milestones", {
    cache: "no-store",
    credentials: "include",
  });
  if (!response.ok) throw new Error(await responseError(response));
  return response.json() as Promise<MilestoneData>;
}

const formatNumber = (value: number) =>
  new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(value);

// The litres can be a very long number, so they have a row of their own.
const BOXES: Record<AdminMilestoneMetricKey, string> = {
  registered_users: "",
  active_users_30d: "border-l",
  total_batches: "col-span-2 border-t md:col-span-1 md:border-l md:border-t-0",
  current_batch_volume_liters: "col-span-2 border-t md:col-span-3",
};

/** Always the whole number, in smaller text when it would not fit in its box. */
function Figure({ value }: { value: number | undefined }) {
  const text = value === undefined ? "–" : formatNumber(value);
  return (
    <div style={{ containerType: "inline-size" }}>
      <p
        className="whitespace-nowrap font-bold leading-tight tabular-nums"
        style={{ fontSize: `min(2.25rem, ${(100 / (text.length * 0.6)).toFixed(2)}cqw)` }}
      >
        {text}
      </p>
    </div>
  );
}

const SHORT_LABELS: Record<AdminMilestoneMetricKey, string> = {
  registered_users: "Registered users",
  active_users_30d: "Active in 30 days",
  total_batches: "Batches logged",
  current_batch_volume_liters: "Litres brewing now",
};
const ORDER = Object.keys(SHORT_LABELS) as AdminMilestoneMetricKey[];

const field = "min-h-11 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-white";
const textButton = "min-h-11 px-2 text-sm text-white/70 underline underline-offset-4 transition hover:text-white disabled:opacity-50";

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
  const [adding, setAdding] = useState(false);
  const [deleteGoalId, setDeleteGoalId] = useState<string | null>(null);

  const loadData = useCallback(async (evaluate = false) => {
    try {
      setError("");
      const initialData = await fetchData();
      setData(initialData);
      // Only asks the server to mark goals when one has been reached.
      const reached = initialData.goals.some(
        (goal) => !goal.fulfilled_at && initialData.metrics[goal.metric_key] >= Number(goal.target_value)
      );
      if (evaluate && reached) {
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
    return refreshWhileVisible(() => loadData(true), 60_000);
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
      setAdding(false);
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

  const unread = (data?.notifications ?? []).filter((notification) => !notification.read_at);

  return (
    <section aria-labelledby="admin-figures-heading" className="mb-10">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="admin-figures-heading" className="text-lg font-semibold text-green-300">Key figures</h2>
        <button type="button" aria-expanded={adding} onClick={() => setAdding((open) => !open)} className={textButton}>
          {adding ? "Close" : "New goal"}
        </button>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-200">{error}</p>}

      {unread.length > 0 && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-green-400/30 bg-green-500/10 px-4 py-2">
          <p className="py-1 text-sm">
            Goal reached: <strong>{unread.map((notification) => notification.goal_title).join(", ")}</strong>. Cheers!
          </p>
          <button
            type="button"
            onClick={() => void markNotificationsRead(unread.map((notification) => notification.id))}
            disabled={busy}
            className={textButton}
          >
            Got it
          </button>
        </div>
      )}

      {adding && (
        <form onSubmit={createGoal} className="mb-4 grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/75 sm:grid-cols-[1fr_1fr_7rem_auto]">
          <label>
            <span className="mb-1 block">Name</span>
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
              required
              placeholder="100 active users"
              className={field}
            />
          </label>
          <label>
            <span className="mb-1 block">Figure</span>
            <select
              value={metricKey}
              onChange={(event) => setMetricKey(event.target.value as AdminMilestoneMetricKey)}
              className={field}
            >
              {ORDER.map((key) => <option key={key} value={key} className="bg-zinc-900">{SHORT_LABELS[key]}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block">Target</span>
            <input
              type="number"
              min="0.1"
              step="any"
              value={targetValue}
              onChange={(event) => setTargetValue(event.target.value)}
              required
              className={field}
            />
          </label>
          <button
            type="submit"
            disabled={busy || !title.trim() || !targetValue}
            className="min-h-11 self-end rounded-lg border border-green-500/60 bg-green-700 px-5 py-2 font-semibold text-white transition hover:bg-green-600 disabled:opacity-50"
          >
            Add goal
          </button>
        </form>
      )}

      <ul aria-busy={loading} className="grid grid-cols-2 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02] md:grid-cols-3">
        {ORDER.map((key) => (
          <li
            key={key}
            className={`min-w-0 border-white/10 p-4 sm:p-5 ${BOXES[key]}`}
          >
            <Figure value={data?.metrics[key]} />
            <p className="mt-1 text-sm text-white/60">{SHORT_LABELS[key]}</p>
            {data?.goals.filter((goal) => goal.metric_key === key).map((goal) => {
              const target = Number(goal.target_value);
              const progress = goal.fulfilled_at
                ? 100
                : target > 0 ? Math.min(100, Math.round((data.metrics[key] / target) * 100)) : 0;
              return (
                <div key={goal.id} className="group mt-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-white/60">
                    <span className="min-w-0 break-words">
                      {goal.fulfilled_at ? `✓ ${goal.title}` : `Goal: ${goal.title}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeleteGoalId(goal.id)}
                      disabled={busy}
                      aria-label={`Delete the goal ${goal.title}`}
                      title="Delete goal"
                      className="-my-2 -mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base text-white/35 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
                    >
                      ×
                    </button>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${goal.title} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                    className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10"
                  >
                    <div className="h-full rounded-full bg-green-300 transition-[width] duration-700" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              );
            })}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={Boolean(deleteGoalId)}
        title="Delete goal?"
        message="Its notifications are deleted too."
        confirmLabel="Delete goal"
        onConfirm={deleteGoal}
        onCancel={() => setDeleteGoalId(null)}
      />
    </section>
  );
}
