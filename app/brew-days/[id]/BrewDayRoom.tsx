"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import RecipePresentation, { type RecipePresentationData } from "@/app/components/RecipePresentation";
import { isBrewDayLive } from "@/lib/brewDays";
import { getBrewDayQuest, questItemIds, withoutSkippedWhirlpool } from "@/lib/brewing/brewDayChecklist";
import { useTranslation } from "@/lib/i18n/useTranslation";
import ActivityComposer from "./ActivityComposer";
import ActivityFeed, { describeActivity } from "./ActivityFeed";
import BrewDayBatchPanel from "./BrewDayBatchPanel";
import InviteFriends from "./InviteFriends";
import BrewCrew, { Avatar } from "./BrewCrew";
import { Confetti, ToastStack, type Toast } from "./Celebrations";
import MobileBrewBar from "./MobileBrewBar";
import QuestPath, { hopTitle } from "./QuestPath";
import SharedTimer from "./SharedTimer";
import {
  formatClock,
  type Activity,
  type Batch,
  type BrewDayEvent,
  type BrewDayHandoff,
  type CompletedStep,
  type Participant,
  type SessionAction,
} from "./brewDayRoomShared";

type RoomResult = {
  event?: BrewDayEvent;
  serverNow?: string;
  userId?: string;
  isHost?: boolean;
  myStatus?: Participant["status"] | "declined";
  participants?: Participant[];
  completedSteps?: CompletedStep[];
  batches?: Batch[];
  handoff?: BrewDayHandoff | null;
  error?: string;
};
type ActivityResult = { activities?: Activity[]; error?: string };

const POLL_INTERVAL_MS = 4000;
const ACTIVITY_ICONS: Record<Activity["activity_type"], string> = {
  note: "💬",
  tasting_note: "👅",
  measurement: "📏",
  photo: "📸",
  step: "🏆",
  timer: "⏱️",
};

export default function BrewDayRoom({
  eventId,
  notificationWarning = false,
  batchStarted = false,
}: {
  eventId: string;
  notificationWarning?: boolean;
  batchStarted?: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [event, setEvent] = useState<BrewDayEvent | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [completedSteps, setCompletedSteps] = useState<CompletedStep[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [handoff, setHandoff] = useState<BrewDayHandoff | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);
  const batchSelectionDirty = useRef(false);
  const [myStatus, setMyStatus] = useState<Participant["status"] | "declined" | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [responding, setResponding] = useState(false);
  const [ending, setEnding] = useState(false);
  const [confirming, setConfirming] = useState<"end" | "delete" | null>(null);
  const closeConfirm = useCallback(() => setConfirming(null), []);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [clockOffset, setClockOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confetti, setConfetti] = useState<{ id: number; pieces: number } | null>(null);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const myUserId = useRef<string | null>(null);
  const seenActivityIds = useRef<Set<string> | null>(null);
  const questWasComplete = useRef<boolean | null>(null);

  const syncedNow = now + clockOffset;
  const live = event ? isBrewDayLive(event.starts_at, event.ends_at, syncedNow) : false;
  const ended = event ? event.ends_at !== null && !live : false;
  const completed = useMemo(
    () => new Map(completedSteps.map((step) => [step.step_id, step])),
    [completedSteps]
  );
  const skippedWhirlpool = ended && !completed.has("whirlpool");
  const quest = useMemo(() => {
    const full = getBrewDayQuest(event?.recipe_snapshot);
    return skippedWhirlpool ? withoutSkippedWhirlpool(full) : full;
  }, [event?.recipe_snapshot, skippedWhirlpool]);
  const stepTitle = useCallback((stepId: string) => {
    const step = quest.steps.find((item) => item.id === stepId);
    if (step) return t(step.title);
    const hop = [...quest.hopAdditions, ...quest.whirlpoolAdditions].find((item) => item.id === stepId);
    return hop ? hopTitle(hop, t) : t("a step");
  }, [quest, t]);

  const pushToast = useCallback((icon: string, text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((current) => [...current.slice(-3), { id, icon, text }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 5000);
  }, []);

  const celebrate = useCallback((pieces: number) => {
    const id = Date.now();
    setConfetti({ id, pieces });
    // A newer burst is left to finish.
    window.setTimeout(() => setConfetti((current) => (current?.id === id ? null : current)), 4200);
  }, []);

  const loadRoom = useCallback(async () => {
    const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}`, {
      cache: "no-store",
      credentials: "include",
    });
    const result: RoomResult = await response.json();
    if (!response.ok || !result.event) {
      throw new Error(result.error || "Could not load this Brew Day.");
    }
    if (result.serverNow) setClockOffset(Date.parse(result.serverNow) - Date.now());
    myUserId.current = result.userId ?? null;
    setEvent(result.event);
    if (!batchSelectionDirty.current) setSelectedBatchId(result.event.batch_id ?? "");
    setIsHost(result.isHost === true);
    setMyStatus(result.myStatus ?? null);
    setParticipants(result.participants ?? []);
    setCompletedSteps(result.completedSteps ?? []);
    setBatches(result.batches ?? []);
    setHandoff(result.handoff ?? null);
  }, [eventId]);

  const loadActivities = useCallback(async () => {
    const response = await fetch(
      `/api/brew-days/${encodeURIComponent(eventId)}/activity`,
      { cache: "no-store", credentials: "include" }
    );
    const result: ActivityResult = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not load Brew Day updates.");
    setActivities(result.activities ?? []);
  }, [eventId]);

  const refresh = useCallback(async () => {
    await Promise.all([loadRoom(), loadActivities()]);
  }, [loadActivities, loadRoom]);

  useEffect(() => {
    let active = true;
    const run = async (initial: boolean) => {
      if (!initial && document.hidden) return;
      try {
        await refresh();
        if (active) setError("");
      } catch (loadError) {
        console.error("Could not load shared Brew Day", loadError);
        if (active) {
          setError(loadError instanceof Error ? t(loadError.message) : t("Could not load this Brew Day."));
        }
      } finally {
        if (active && initial) setLoading(false);
      }
    };
    void run(true);
    const refreshId = window.setInterval(() => void run(false), POLL_INTERVAL_MS);
    const onVisible = () => {
      if (!document.hidden) void run(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.clearInterval(refreshId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, t]);

  useEffect(() => {
    const clockId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clockId);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (seenActivityIds.current === null) {
      seenActivityIds.current = new Set(activities.map((activity) => activity.id));
      return;
    }
    const seen = seenActivityIds.current;
    const fresh = activities.filter((activity) => !seen.has(activity.id));
    if (!fresh.length) return;
    fresh.forEach((activity) => seen.add(activity.id));
    setFreshIds(new Set(fresh.map((activity) => activity.id)));
    let stepCompleted = false;
    for (const activity of [...fresh].reverse()) {
      if (activity.activity_type === "step") stepCompleted = true;
      if (activity.actor_id !== myUserId.current) {
        pushToast(
          ACTIVITY_ICONS[activity.activity_type],
          `${activity.username} ${describeActivity(activity, stepTitle, t)}`
        );
      }
    }
    if (stepCompleted) celebrate(36);
  }, [activities, celebrate, loading, pushToast, stepTitle, t]);

  const itemIds = questItemIds(quest);
  const totalItems = itemIds.length;
  const doneItems = itemIds.filter((id) => completed.has(id)).length;
  const questComplete = totalItems > 0 && doneItems === totalItems;

  useEffect(() => {
    if (loading || !event) return;
    if (questWasComplete.current === false && questComplete && !ended) {
      celebrate(140);
      pushToast("🏆", t("Quest complete! Great brewing, crew!"));
    }
    questWasComplete.current = questComplete;
  }, [celebrate, ended, event, loading, pushToast, questComplete, t]);

  const canWrite = (myStatus === "host" || myStatus === "accepted") && live;
  const wasEnded = useRef<boolean | null>(null);

  useEffect(() => {
    if (loading || !event) return;
    if (wasEnded.current === false && ended) {
      celebrate(90);
      pushToast("🏁", t("The Brew Day is wrapped up. Cheers, crew!"));
    }
    wasEnded.current = ended;
  }, [celebrate, ended, event, loading, pushToast, t]);

  async function endBrewDay() {
    setEnding(true);
    setError("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end" }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not end the Brew Day");
      await refresh();
    } catch (endError) {
      console.error("Could not end Brew Day", endError);
      setError(endError instanceof Error ? t(endError.message) : t("Could not end the Brew Day"));
    } finally {
      setEnding(false);
    }
    return true;
  }

  async function runSessionAction(action: SessionAction) {
    const key = action.action === "complete_step" || action.action === "undo_step" ? `step:${action.stepId}` : "timer";
    setBusyKey(key);
    setError("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}/session`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update the Brew Day.");
      await refresh();
    } catch (actionError) {
      console.error("Could not update shared Brew Day session", actionError);
      setError(actionError instanceof Error ? t(actionError.message) : t("Could not update the Brew Day."));
    } finally {
      setBusyKey(null);
    }
  }

  async function respondToInvitation(status: "accepted" | "declined") {
    setResponding(true);
    setError("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const result: { status?: Participant["status"]; error?: string } = await response.json();
      if (!response.ok || !result.status) {
        throw new Error(result.error || "Could not update invitation.");
      }
      setMyStatus(result.status);
      if (status === "declined") {
        router.push("/brew-days");
        return;
      }
      celebrate(60);
      pushToast("🎉", t("You joined the crew!"));
      await loadRoom();
    } catch (responseError) {
      console.error("Could not respond to Brew Day invitation", responseError);
      setError(responseError instanceof Error ? t(responseError.message) : t("Could not update invitation."));
    } finally {
      setResponding(false);
    }
  }

  async function saveLinkedBatch() {
    setSavingBatch(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: selectedBatchId || null }),
      });
      const result: { batchId?: string | null; error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update linked batch.");
      batchSelectionDirty.current = false;
      await loadRoom();
      setNotice(t(selectedBatchId ? "Batch linked to Brew Day." : "Batch unlinked from Brew Day."));
    } catch (saveError) {
      console.error("Could not update linked Brew Day batch", saveError);
      setError(saveError instanceof Error ? t(saveError.message) : t("Could not update linked batch."));
    } finally {
      setSavingBatch(false);
    }
  }

  async function postText(type: "note" | "tasting_note" | "measurement", content: string) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}/activity`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, content }),
      });
      const result: { activity?: Activity; error?: string } = await response.json();
      if (!response.ok || !result.activity) {
        throw new Error(result.error || "Could not post update.");
      }
      seenActivityIds.current?.add(result.activity.id);
      setFreshIds(new Set([result.activity.id]));
      setActivities((current) => [result.activity!, ...current].slice(0, 100));
      return true;
    } catch (postError) {
      console.error("Could not post Brew Day update", postError);
      setError(postError instanceof Error ? t(postError.message) : t("Could not post update."));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function uploadPhoto(formData: FormData) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}/activity`, {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const result: { activity?: Activity; error?: string } = await response.json();
      if (!response.ok || !result.activity) {
        throw new Error(result.error || "Could not upload photo.");
      }
      seenActivityIds.current?.add(result.activity.id);
      setFreshIds(new Set([result.activity.id]));
      setActivities((current) => [result.activity!, ...current].slice(0, 100));
      return true;
    } catch (uploadError) {
      console.error("Could not upload Brew Day photo", uploadError);
      setError(uploadError instanceof Error ? t(uploadError.message) : t("Could not upload photo."));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function deleteBrewDay() {
    setError("");
    try {
      const response = await fetch(`/api/brew-days/${encodeURIComponent(eventId)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const result: { error?: string; warning?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not delete Brew Day.");
      if (result.warning) setNotice(t(result.warning));
      router.push("/brew-days");
    } catch (deleteError) {
      console.error("Could not delete Brew Day", deleteError);
      setError(deleteError instanceof Error ? t(deleteError.message) : t("Could not delete Brew Day."));
    }
    return true;
  }

  if (loading) {
    return <p className="text-white/60">{t("Loading shared workspace…")}</p>;
  }
  if (!event) {
    return (
      <p role="alert" className="rounded-lg border border-red-300/20 bg-red-950/30 p-4 text-red-200">
        {error || t("Could not load this Brew Day.")}
      </p>
    );
  }

  const recipe = (event.recipe_snapshot ?? {}) as Record<string, unknown>;
  const recipeName = typeof recipe.name === "string" ? recipe.name : t("Recipe");
  const recipeData = { ...recipe, type: typeof recipe.type === "string" ? recipe.type : "Other" } as RecipePresentationData;
  const startsAt = Date.parse(event.starts_at);
  const endsAt = event.ends_at ? Date.parse(event.ends_at) : null;
  const upcoming = syncedNow < startsAt;
  const percent = totalItems ? Math.round((doneItems / totalItems) * 100) : 0;
  const onlineParticipants = participants.filter((participant) => participant.status !== "invited" && participant.online);
  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;

  return (
    <div>
      {confetti && <Confetti burstId={confetti.id} pieces={confetti.pieces} />}
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
      <ConfirmDialog
        open={confirming === "end"}
        title={t("End Brew Day")}
        message={questComplete
          ? t("End this Brew Day? The shared workspace becomes read-only for everyone.")
          : t("Some steps are not done yet. End this Brew Day anyway? The shared workspace becomes read-only for everyone.")}
        confirmLabel={t("End Brew Day")}
        pendingLabel={t("Ending…")}
        onConfirm={endBrewDay}
        onCancel={closeConfirm}
      />
      <ConfirmDialog
        open={confirming === "delete"}
        title={t("Delete Brew Day")}
        message={[
          t("Delete this Brew Day and its shared updates?"),
          handoff?.stock?.status === "taken" && handoff.stock.taken.length > 0 &&
            t(ended
              ? "The ingredients it used are not put back in your inventory."
              : "The ingredients it took are put back in your inventory."),
        ].filter(Boolean).join(" ")}
        confirmLabel={t("Delete Brew Day")}
        onConfirm={deleteBrewDay}
        onCancel={closeConfirm}
      />

      <header className="relative mb-4 overflow-hidden rounded-2xl border border-white/10 bg-black/60 p-4 backdrop-blur-md sm:mb-6 sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-green-500/10 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-amber-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4 sm:gap-6">
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <p className={`mb-2 inline-flex sm:mb-3 items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-widest ${
              live ? "bg-red-500/20 text-red-200" : upcoming ? "bg-sky-500/20 text-sky-200" : "bg-white/10 text-white/70"
            }`}>
              {live && (
                <span aria-hidden="true" className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
                </span>
              )}
              {live ? t("Live now") : upcoming ? t("Upcoming Brew Day") : t("Brew Day complete")}
            </p>
            <h1 className="break-words text-2xl font-black leading-tight text-green-300 sm:text-4xl">{event.title}</h1>
            <p className="mt-2 text-sm text-white/65">
              🍺 {recipeName}
              {event.batch_name && <> · {t("Linked batch")}: {event.batch_name}</>}
            </p>
            {live && (
              <div className="mt-3 flex items-center gap-3 sm:mt-4">
                <div className="flex -space-x-2">
                  {onlineParticipants.slice(0, 6).map((participant) => (
                    <Avatar key={participant.user_id} src={participant.avatar_url} size="sm" />
                  ))}
                </div>
                <p className="text-sm text-white/70">
                  {t("{count} brewing right now").replace("{count}", String(onlineParticipants.length))}
                </p>
              </div>
            )}
          </div>

          <div className="flex w-full items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 p-3 sm:w-auto sm:justify-start sm:gap-5 sm:border-0 sm:bg-transparent sm:p-0">
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-widest text-white/50">
                {live ? t("Brewing for") : upcoming ? t("Starts in") : t("Wrapped up")}
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums text-white sm:text-4xl">
                {live
                  ? formatClock(syncedNow - startsAt)
                  : upcoming
                    ? formatClock(startsAt - syncedNow)
                    : endsAt !== null
                      ? `🏁 ${formatClock(endsAt - startsAt)}`
                      : "🏁"}
              </p>
              {isHost && live && (
                <button
                  type="button"
                  disabled={ending}
                  onClick={() => setConfirming("end")}
                  className="mt-3 min-h-10 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20 disabled:cursor-wait disabled:opacity-60"
                >
                  {ending ? t("Ending…") : `🏁 ${t("End Brew Day")}`}
                </button>
              )}
            </div>
            <div className="relative h-16 w-16 shrink-0 sm:h-20 sm:w-20" role="img" aria-label={t("Brew quest progress") + `: ${percent}%`}>
              <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle cx="40" cy="40" r={ringRadius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="8" />
                <circle
                  cx="40"
                  cy="40"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#brew-day-progress)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - percent / 100)}
                  className="transition-[stroke-dashoffset] duration-700"
                />
                <defs>
                  <linearGradient id="brew-day-progress" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#22c55e" />
                    <stop offset="100%" stopColor="#fcd34d" />
                  </linearGradient>
                </defs>
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-white">
                {questComplete ? "🏆" : `${percent}%`}
              </span>
            </div>
          </div>
        </div>
        {batchStarted && (
          <p role="status" className="relative mt-4 rounded-lg border border-green-300/20 bg-green-950/40 p-3 text-sm text-green-100">
            🍺 {t("Batch started and linked to this Brew Day.")}
          </p>
        )}
        {notificationWarning && (
          <p role="status" className="relative mt-4 rounded-lg border border-amber-300/20 bg-amber-950/30 p-3 text-sm text-amber-100">
            {t("Brew Day created, but some invitation notifications could not be sent.")}
          </p>
        )}
        {!live && (
          <p className="relative mt-4 rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-white/65">
            {upcoming
              ? t("This workspace opens for updates when the Brew Day starts.")
              : t("The host has ended this Brew Day. The shared record is read-only.")}
          </p>
        )}
      </header>

      {myStatus === "invited" && (
        <section className="brew-day-pop mb-6 rounded-2xl border border-amber-300/30 bg-gradient-to-br from-amber-700/60 to-black/70 p-6 text-center backdrop-blur-md">
          <p aria-hidden="true" className="text-4xl">🍻</p>
          <h2 className="mt-2 text-xl font-bold text-amber-50">{t("You are invited to this Brew Day.")}</h2>
          <p className="mt-1 text-sm text-white/75">{t("Join the crew to tick off steps, run timers, and share the fun.")}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              disabled={responding}
              onClick={() => void respondToInvitation("accepted")}
              className="min-h-11 rounded-lg bg-green-600 px-6 py-2 font-semibold hover:bg-green-500 disabled:opacity-60"
            >
              {responding ? t("Saving…") : t("Join the crew")}
            </button>
            <button
              type="button"
              disabled={responding}
              onClick={() => void respondToInvitation("declined")}
              className="min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-60"
            >
              {t("Decline")}
            </button>
          </div>
        </section>
      )}

      {error && <p role="alert" className="mb-4 rounded-lg border border-red-300/20 bg-red-950/60 p-3 text-sm text-red-200">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg border border-green-300/20 bg-green-950/60 p-3 text-sm text-green-100">{notice}</p>}

      {/* Below lg both columns use display: contents so their sections can be reordered in one stack. */}
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="contents lg:block lg:space-y-5">
          <div className="order-1">
            <QuestPath
              quest={quest}
              brewProcess={recipeData.brew_process}
              completed={completed}
              canWrite={canWrite}
              busyKey={busyKey}
              activeTimerId={event.timer_step_id}
              onAction={(action) => void runSessionAction(action)}
            />
          </div>
          {canWrite && (
            <div className="order-3">
              <ActivityComposer saving={saving} onPostText={postText} onUploadPhoto={uploadPhoto} />
            </div>
          )}
          <div className="order-4">
            <ActivityFeed activities={activities} stepTitle={stepTitle} freshIds={freshIds} />
          </div>
        </div>

        <aside className="contents lg:block lg:space-y-5">
          <div id="shared-timer" className="order-2 scroll-mt-4">
            <SharedTimer
              event={event}
              quest={quest}
              now={syncedNow}
              completed={completed}
              canWrite={canWrite}
              busy={busyKey === "timer"}
              onAction={(action) => void runSessionAction(action)}
            />
          </div>
          <div className="order-5">
            <BrewCrew participants={participants}>
              {isHost && <InviteFriends eventId={eventId} ended={!live && !upcoming} onInvited={loadRoom} />}
            </BrewCrew>
          </div>
          <details className="order-6 group rounded-xl border border-white/10 bg-black/60 backdrop-blur-md">
            <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-5 py-3 text-sm font-semibold uppercase tracking-widest text-green-300">
              {t("Recipe book")}
              <span aria-hidden="true" className="transition-transform group-open:rotate-180">▾</span>
            </summary>
            <div className="border-t border-white/10 p-4">
              <p className="mb-3 font-semibold text-white">{recipeName}</p>
              <RecipePresentation recipe={recipeData} compact />
            </div>
          </details>
          {isHost && handoff && (
            <div className="order-7">
              <BrewDayBatchPanel
                eventId={eventId}
                recipeId={event.recipe_id}
                recipeType={recipe.type}
                volume={recipe.volume}
                handoff={handoff}
                onChanged={loadRoom}
                onError={setError}
                onNotice={setNotice}
              />
            </div>
          )}
          {isHost && (
            <details className="order-8 group rounded-xl border border-white/10 bg-black/60 backdrop-blur-md">
              <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 px-5 py-3 text-sm font-semibold uppercase tracking-widest text-white/70">
                {t("Host tools")}
                <span aria-hidden="true" className="transition-transform group-open:rotate-180">▾</span>
              </summary>
              <div className="space-y-4 border-t border-white/10 p-4">
                <div>
                  <label htmlFor="linked-brew-day-batch" className="mb-2 block text-sm font-semibold text-green-200">
                    {t("Link an existing batch (optional)")}
                  </label>
                  <select
                    id="linked-brew-day-batch"
                    value={selectedBatchId}
                    onChange={(inputEvent) => {
                      batchSelectionDirty.current = true;
                      setSelectedBatchId(inputEvent.target.value);
                    }}
                    className="min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-sm"
                  >
                    <option value="">{t("No batch linked yet")}</option>
                    {batches.map((batch) => (
                      <option key={batch.id} value={batch.id}>
                        {batch.name || t("Untitled batch")}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 text-xs text-white/55">
                    {t("Link one of your batches to this Brew Day, or unlink it by choosing no batch.")}
                  </p>
                  <button
                    type="button"
                    onClick={() => void saveLinkedBatch()}
                    disabled={savingBatch || !batchSelectionDirty.current}
                    className="mt-3 min-h-10 w-full rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingBatch ? t("Saving…") : t("Save linked batch")}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirming("delete")}
                  className="min-h-10 w-full rounded-lg border border-red-300/30 px-3 py-2 text-sm text-red-200 hover:bg-red-950/40"
                >
                  {t("Delete Brew Day")}
                </button>
              </div>
            </details>
          )}
        </aside>
      </div>

      {live && (
        <MobileBrewBar
          event={event}
          quest={quest}
          completed={completed}
          now={syncedNow}
          percent={percent}
          canWrite={canWrite}
          busyKey={busyKey}
          onAction={(action) => void runSessionAction(action)}
        />
      )}
    </div>
  );
}
