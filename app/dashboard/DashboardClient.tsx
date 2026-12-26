"use client";

import PageLoading from "@/app/components/PageLoading";
import { useState, useEffect, useRef } from "react";
import { motion, useAnimationControls } from "framer-motion";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "../../lib/supabase/supabaseBrowser";
import { getNextMotd } from "../../lib/motd/motdList";
import MenuOverlay from "@/app/components/MenuOverlay";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import PageHeading from "@/app/components/PageHeading";
import FermentationBubbles from "@/app/components/FermentationBubbles";
import DashboardGuide from "./DashboardGuide";
import { PREMIUM_MAX_VESSELS } from "@/lib/vessels/limits";
import {
  getReducedMotionPreference,
  REDUCED_MOTION_EVENT,
} from "@/lib/accessibility/reducedMotion";
import { translateBatchError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { VEGETABLES } from "@/lib/recipes/vegetables";


interface KarType {
  id: string;
  nummer: number;
  created_at: string;
  status: "Aktiv" | "Ledig" | "Sekundær" | "Conditioning";
  batchName?: string | null;
  batchType?: string | null;
  activeBatchId?: string | null;
  latestReading?: { sg: number | string; created_at: string } | null;
  nextReminder?: {
    type: "manual" | "sg_check";
    message: string;
    remind_at: string;
  } | null;
  /** Without a name when someone else owns the vessel. */
  reservation?: { date: string; name?: string | null } | null;
  isShared: boolean;
}

interface DashboardResponse {
  username: string;
  maxVessels: number;
  kar: KarType[];
  sharedKar: (KarType & { ownerUsername: string })[];
}

export type DashboardContent = DashboardResponse & { loadedAt: number };

const DASHBOARD_FRESH_MS = 10_000;
// The remembered dashboard is replaced by the new one, which should keep the same greeting.
let currentMotd = { text: "", at: 0 };

function displayBatchName(
  batchName: string | null | undefined,
  fallback: string
): string {
  const name = batchName?.trim();
  const normalizedName = name?.toLowerCase();
  return name && normalizedName !== "null" && normalizedName !== "undefined"
    ? name
    : fallback;
}

/** Empty with nothing planned. A reserved vessel is not unused, so it is not faded. */
function isUnusedVessel(vessel: KarType): boolean {
  return vessel.status === "Ledig" && !vessel.reservation;
}

function sharedVesselName(vessel: KarType & { ownerUsername: string }): string {
  return displayBatchName(vessel.batchName, `Vessel ${vessel.nummer}`);
}

function vesselStageLabel({ status, batchType }: KarType, t: (key: string) => string): string {
  if (status === "Aktiv") return t(batchType === VEGETABLES ? "Fermenting" : "Primary fermentation");
  if (status === "Sekundær") return t("Secondary fermentation");
  if (status === "Conditioning") return t("Conditioning");
  return t("Empty vessel");
}

const sharedVesselTextureStyle = {
  backgroundImage:
    "radial-gradient(rgb(255 255 255 / 3%) 0.65px, transparent 0.65px)",
  backgroundSize: "7px 7px",
};

const sharedVesselIconStyle = {
  color: "var(--user-accent)",
};

function isCreatedKar(
  value: unknown
): value is Pick<KarType, "id" | "nummer" | "created_at"> {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "nummer" in value &&
    typeof value.nummer === "number" &&
    "created_at" in value &&
    typeof value.created_at === "string"
  );
}

export default function DashboardClient({
  content,
  preview = false,
}: {
  // The dashboard as it was when the page was made.
  content?: DashboardContent;
  // Shows a remembered dashboard while the page is on its way, without loading anything.
  preview?: boolean;
}) {
  const { t, locale } = useTranslation();
  const { user } = useAuthContext();
  const userId = user?.id;
  const [initial] = useState(() => {
    // Next.js can also bring back an old page, which may be older than what was last shown.
    const remembered = recallPage<DashboardContent>(userId, "dashboard");
    return remembered && (!content || remembered.loadedAt > content.loadedAt) ? remembered : content;
  });
  const loadedAt = useRef(initial?.loadedAt ?? 0);
 
  const router = useRouter();
  const addVesselAnimation = useAnimationControls();
  const addVesselPlusAnimation = useAnimationControls();
  const addVesselSparkleAnimation = useAnimationControls();
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(true);

  const [loading, setLoading] = useState(!initial);
  const [loadError, setLoadError] = useState("");
  const [username, setUsername] = useState(initial?.username ?? "");
  const [kar, setKar] = useState<KarType[]>(initial?.kar ?? []);
  const [sharedKar, setSharedKar] = useState<
    (KarType & { ownerUsername: string })[]
  >(initial?.sharedKar ?? []);
  const [motd, setMotd] = useState("");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedKars, setSelectedKars] = useState<string[]>([]);
  const [confirmDeleteVessels, setConfirmDeleteVessels] = useState(false);
  const [sharedVesselToLeave, setSharedVesselToLeave] = useState<
    (KarType & { ownerUsername: string }) | null
  >(null);
  const [leavingSharedVessel, setLeavingSharedVessel] = useState(false);
  const [fadeMessage, setFadeMessage] = useState("");
  const [maxVessels, setMaxVessels] = useState(initial?.maxVessels ?? 6);
  const [creatingKar, setCreatingKar] = useState(false);
  const [movingBatchId, setMovingBatchId] = useState<string | null>(null);
  const [moveSourceVesselId, setMoveSourceVesselId] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    sourceVesselId: string;
    targetVesselId: string;
  } | null>(null);
  const [moveNotice, setMoveNotice] = useState<{
    message: string;
    isError: boolean;
  } | null>(null);
  const dashboardLoadInProgress = useRef(false);
  const lastSilentDashboardLoad = useRef(0);

// ⭐ Hent MOTD ved mount
useEffect(() => {
  if (Date.now() - currentMotd.at > 5_000) currentMotd = { text: getNextMotd(), at: Date.now() };
  setMotd(currentMotd.text);
}, []);

useEffect(() => {
  if (preview || loading || loadError) return;
  rememberPage(userId, "dashboard", { username, maxVessels, kar, sharedKar, loadedAt: loadedAt.current });
}, [preview, loading, loadError, userId, username, maxVessels, kar, sharedKar]);

useEffect(() => {
  const updateMotionPreference = () =>
    setPrefersReducedMotion(getReducedMotionPreference());
  const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
  updateMotionPreference();
  window.addEventListener(REDUCED_MOTION_EVENT, updateMotionPreference);
  motionMedia.addEventListener("change", updateMotionPreference);

  return () => {
    window.removeEventListener(REDUCED_MOTION_EVENT, updateMotionPreference);
    motionMedia.removeEventListener("change", updateMotionPreference);
  };
}, []);

// ⭐ Last dashboard-data når router endres
useEffect(() => {
  if (preview) return;
  if (!initial) {
    loadDashboardData();
  } else if (Math.abs(Date.now() - initial.loadedAt) > DASHBOARD_FRESH_MS) {
    loadDashboardData(true);
  } else {
    lastSilentDashboardLoad.current = Date.now();
  }

  // Page may be kept alive by the router cache/bfcache, so refetch when it becomes visible again
  const refresh = () => {
    if (document.visibilityState === "visible") loadDashboardData(true);
  };
  const onPageShow = () => loadDashboardData(true);

  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", onPageShow);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.removeEventListener("focus", refresh);
    window.removeEventListener("pageshow", onPageShow);
    document.removeEventListener("visibilitychange", refresh);
  };
}, []);

  async function getToken() {
  const {
    data: { session },
  } = await supabaseBrowser.auth.getSession();

  return session?.access_token || null;
}

  async function loadDashboardData(silent = false) {
    if (dashboardLoadInProgress.current) return;
    if (
      silent &&
      Date.now() - lastSilentDashboardLoad.current < 15_000
    ) {
      return;
    }
    dashboardLoadInProgress.current = true;
    if (silent) lastSilentDashboardLoad.current = Date.now();
    if (!silent) setLoading(true);
    setLoadError("");

    try {
      const token = await getToken();
      if (!token) {
        router.replace("/");
        return;
      }

      const response = await fetch("/api/dashboard", {
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
        cache: "no-store",
      });

      if (response.status === 401) {
        router.replace("/");
        return;
      }

      if (!response.ok) {
        throw new Error(`Dashboard request failed (${response.status})`);
      }

      const data: DashboardResponse = await response.json();
      if (!Array.isArray(data.kar) || !Array.isArray(data.sharedKar)) {
        throw new Error("Dashboard response did not include vessel data");
      }

      loadedAt.current = Date.now();
      setUsername(data.username ?? "Unknown");
      setMaxVessels(data.maxVessels);
      setKar(data.kar);
      setSharedKar(data.sharedKar);
    } catch (error) {
      console.error("Failed to load dashboard data", error);
      setLoadError(t("Could not load your dashboard. Please try again."));
    } finally {
      dashboardLoadInProgress.current = false;
      setLoading(false);
    }
  }

  function toggleSelectMode() {
    setSelectMode(!selectMode);
    setSelectedKars([]);
    setMoveSourceVesselId(null);
    setPendingMove(null);
  }

  function toggleKarSelection(id: string) {
    setSelectedKars((prev) =>
      prev.includes(id)
        ? prev.filter((k) => k !== id)
        : [...prev, id]
    );
  }

  const selectedActiveBatches = kar.filter(
    (vessel) =>
      selectedKars.includes(vessel.id) &&
      vessel.activeBatchId &&
      (vessel.status === "Aktiv" || vessel.status === "Sekundær" || vessel.status === "Conditioning")
  );
  const vesselGridItemCount = kar.length + (kar.length < maxVessels ? 1 : 0);
  const maxGridColumns = maxVessels >= PREMIUM_MAX_VESSELS ? 5 : 3;
  const vesselGridColumns = Math.min(
    maxGridColumns,
    Math.max(1, Math.ceil(Math.sqrt(vesselGridItemCount)))
  );

  const deleteConfirmationMessage =
    selectedActiveBatches.length > 0
      ? `${t("Deleting these vessels will also cancel and permanently delete")} ${
          selectedActiveBatches.length === 1
            ? `${t("the active batch")} “${displayBatchName(selectedActiveBatches[0].batchName, t("Unnamed batch"))}” ${t("and its notes")}`
            : `${selectedActiveBatches.length} active batches (${selectedActiveBatches
                .map((vessel) => displayBatchName(vessel.batchName, t("Unnamed batch")))
                .join(", ")}) ${t("and their notes")}`
        }. ${t("Delete")} ${selectedKars.length} ${t("selected vessels")}? ${t("This action cannot be undone.")}`
      : `${t("Delete")} ${selectedKars.length} ${t("selected vessels")}? ${t("This action cannot be undone.")}`;

  async function deleteSelectedKars() {
    try {
      const token = await getToken();
      const response = await fetch("/kar/delete-multiple", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      credentials: "include",
      body: JSON.stringify({ ids: selectedKars }),
    });

      if (!response.ok) {
        throw new Error(`Vessel deletion failed (${response.status})`);
      }

      await supabaseBrowser.auth.refreshSession();
      await loadDashboardData();
      toggleSelectMode();
      return true;
    } catch (error) {
      console.error("Could not delete selected vessels", error);
      setFadeMessage(t("Could not delete the selected vessels. Please try again."));
      setTimeout(() => setFadeMessage(""), 3000);
      return false;
    }
  }

  async function createKar() {
    if (creatingKar || kar.length >= maxVessels) return;

    setCreatingKar(true);
    try {
      const token = await getToken();
      if (!token) {
        router.replace("/");
        return;
      }

      const res = await fetch("/kar/create", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
      });

      if (res.status === 401) {
        router.replace("/");
        return;
      }

      if (res.status === 409) {
        setFadeMessage(`${t("You have reached your limit of")} ${maxVessels} ${t("vessels")}`);
        setTimeout(() => setFadeMessage(""), 2500);
        await loadDashboardData();
        return;
      }

      if (!res.ok) {
        throw new Error(`Vessel creation failed (${res.status})`);
      }

      const payload: unknown = await res.json();
      const createdKar =
        typeof payload === "object" && payload !== null && "kar" in payload
          ? payload.kar
          : null;

      if (!isCreatedKar(createdKar)) {
        console.error("Vessel creation response did not include the created vessel");
        setFadeMessage(t("Vessel was created, but could not be displayed. Please reload."));
        setTimeout(() => setFadeMessage(""), 4000);
        return;
      }

      setKar((current) =>
        current.some((vessel) => vessel.id === createdKar.id)
          ? current
          : [
              ...current,
              {
                id: createdKar.id,
                nummer: current.length + 1,
                created_at: createdKar.created_at,
                status: "Ledig",
                batchName: null,
                isShared: false,
              },
            ]
      );
    } catch (error) {
      console.error("Failed to create vessel", error);
      setFadeMessage(t("Could not create vessel. Please try again."));
      setTimeout(() => setFadeMessage(""), 2500);
    } finally {
      setCreatingKar(false);
    }
  }

  async function leaveSharedVessel() {
    if (!sharedVesselToLeave || leavingSharedVessel) return false;
    setLeavingSharedVessel(true);
    try {
      const response = await fetch(
        `/api/kar/${sharedVesselToLeave.id}/contributors`,
        {
          method: "DELETE",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leave: true }),
        }
      );
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error || t("Could not leave the shared vessel."));
      }
      setSharedKar((current) =>
        current.filter((vessel) => vessel.id !== sharedVesselToLeave.id)
      );
      return true;
    } catch (error) {
      console.error("Could not leave shared vessel", error);
      setFadeMessage(
        error instanceof Error && !(error instanceof TypeError)
          ? translateBatchError(error.message, t)
          : t("Could not leave the shared vessel. Please try again.")
      );
      setTimeout(() => setFadeMessage(""), 3000);
      return false;
    } finally {
      setLeavingSharedVessel(false);
    }
  }

  async function moveBatch(batchId: string, sourceVesselId: string, targetVesselId: string) {
    if (movingBatchId || sourceVesselId === targetVesselId) return;

    setMovingBatchId(batchId);
    setMoveNotice(null);
    try {
      const response = await fetch("/api/batches/move", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, sourceVesselId, targetVesselId }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        throw new Error(result.error || t("Could not move the batch."));
      }

      setMoveNotice({
        message: `${t("Batch moved from Vessel")} ${
          kar.find((vessel) => vessel.id === sourceVesselId)?.nummer ?? ""
        } ${t("to Vessel")} ${
          kar.find((vessel) => vessel.id === targetVesselId)?.nummer ?? ""
        }.`,
        isError: false,
      });
      setMoveSourceVesselId(null);
      await loadDashboardData();
    } catch (error) {
      console.error("Could not move batch to another vessel", error);
      setMoveNotice({
        message:
          error instanceof Error && !(error instanceof TypeError)
            ? translateBatchError(error.message, t)
            : t("Could not move the batch. Please try again."),
        isError: true,
      });
    } finally {
      setMovingBatchId(null);
    }
  }

  const activeVessels = [...kar, ...sharedKar].filter(
    (vessel) =>
      vessel.activeBatchId &&
      (vessel.status === "Aktiv" || vessel.status === "Sekundær" || vessel.status === "Conditioning")
  );

  if (loading) {
  return (
    <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
      <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
        {t("Loading dashboard…")}
      </div>
    </PageLoading>
  );
}

  

  return (
    <div
      className={`relative mx-auto rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-8 sm:pt-16 ${
        vesselGridColumns >= 5
          ? "max-w-5xl"
          : vesselGridColumns === 4
            ? "max-w-4xl"
            : "max-w-3xl"
      }`}
    >
      {fadeMessage && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-red-600/80 text-white px-4 py-2 rounded-lg animate-fadeOut z-50">
          {fadeMessage}
        </div>
      )}

      {/* MENU */}
      <div className="absolute right-4 top-2 z-50 sm:top-4">
        <MenuOverlay current="dashboard" />
      </div>

      <PageHeading title={t("Ferment-station")} />

      <p className="text-center text-zinc-300 mt-3 mb-10 italic">
        {motd ? t(motd) : ""}
      </p>

      <nav aria-label={t("Brewing workflow shortcuts")} className="mb-8 flex flex-wrap justify-center gap-3">
        <a
          href="/my-recipes"
          className="rounded-lg border border-green-500/50 bg-green-800/60 px-4 py-2 text-sm font-semibold shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-green-700 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
        >
          {t("Plan a recipe")}
        </a>
        <a
          href="/batch-history"
          className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-white/20 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
        >
          {t("Review batches")}
        </a>
        <a
          href="/brew-insights"
          className="rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-white/20 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
        >
          {t("Learn from results")}
        </a>
      </nav>

      {loadError && (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-red-500/50 bg-red-700/30 p-4 text-center"
        >
          <p>{loadError}</p>
          <button
            onClick={() => loadDashboardData()}
            className="mt-3 rounded-lg border border-white/20 bg-white/10 px-4 py-2 hover:bg-white/20"
          >
            {t("Try again")}
          </button>
        </div>
      )}

      <h2 className="mb-6 text-center text-2xl font-semibold text-green-300">
        {t("Your vessels")}
      </h2>
      {selectMode && moveSourceVesselId && (
        <p className="mb-4 rounded-lg border border-green-400/30 bg-green-950/30 px-4 py-3 text-center text-sm text-green-100">
          {t("Choose an empty vessel to move")} “
          {displayBatchName(
            kar.find((vessel) => vessel.id === moveSourceVesselId)?.batchName,
            t("active batch")
          )}
          ” {t("from Vessel")}{" "}
          {kar.find((vessel) => vessel.id === moveSourceVesselId)?.nummer}.
        </p>
      )}

      {moveNotice && (
        <p
          role={moveNotice.isError ? "alert" : "status"}
          className={`mb-4 rounded-lg border px-4 py-3 text-center text-sm ${
            moveNotice.isError
              ? "border-red-400/30 bg-red-950/40 text-red-200"
              : "border-green-400/30 bg-green-950/40 text-green-200"
          }`}
        >
          {moveNotice.message}
        </p>
      )}

      <div
        className="mx-auto flex w-full flex-wrap items-start justify-center gap-4 sm:gap-6"
        style={{
          maxWidth: `calc(${vesselGridColumns} * 8rem + ${vesselGridColumns - 1} * 1.5rem)`,
        }}
      >
        {kar.map((k) => (
          <div key={k.id} className="flex w-32 flex-col items-center gap-3">
          <motion.a
            layout="position"
            transition={{ layout: { duration: 0.22, ease: "easeOut" } }}
            href={selectMode ? "#" : `/kar/${k.id}`}
            onClick={(e) => {
              if (selectMode) {
                e.preventDefault();

                if (moveSourceVesselId) {
                  if (k.id !== moveSourceVesselId && k.status === "Ledig") {
                    setPendingMove({
                      sourceVesselId: moveSourceVesselId,
                      targetVesselId: k.id,
                    });
                    setMoveNotice(null);
                  } else if (k.id !== moveSourceVesselId) {
                    setMoveNotice({
                      message: t("Choose an empty vessel as the destination."),
                      isError: true,
                    });
                  }
                  return;
                }

                toggleKarSelection(k.id);
              }
            }}
            className={`relative rounded-xl border-0 p-4 ${isUnusedVessel(k) && !selectMode ? "bg-white/[0.03] [&>*]:opacity-75 hover:[&>*]:opacity-100" : "bg-white/5"} w-32 h-32 flex flex-col items-center justify-center shadow-md shadow-black/20 transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-lg hover:shadow-black/30 overflow-hidden motion-reduce:transition-none motion-reduce:hover:translate-y-0
              ${
                selectMode && selectedKars.includes(k.id)
                  ? "ring-4 ring-red-500"
                  : ""
              }
              ${
                selectMode && moveSourceVesselId === k.id
                  ? "ring-4 ring-green-800"
                  : ""
              }
              ${
                selectMode &&
                moveSourceVesselId &&
                k.id !== moveSourceVesselId &&
                k.status === "Ledig"
                  ? "ring-2 ring-green-400/60 cursor-pointer"
                  : ""
              }
              ${k.reservation && k.status === "Ledig" ? "outline-dashed outline-1 -outline-offset-1 outline-green-400/50" : ""}
              ${selectMode && !moveSourceVesselId ? "cursor-pointer" : ""}
              hover:bg-white/10
            `}
          >
            {k.isShared && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0"
                style={sharedVesselTextureStyle}
              />
            )}
            {k.isShared && (
              <span
                title={t("Shared with others")}
                aria-label={t("Shared with others")}
                style={sharedVesselIconStyle}
                className="absolute right-2 top-2 z-20 flex h-6 w-6 items-center justify-center"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-3.5 w-3.5"
                >
                  <circle cx="6" cy="6" r="2.25" stroke="currentColor" strokeWidth="1.5" />
                  <circle cx="14" cy="6" r="2.25" stroke="currentColor" strokeWidth="1.5" />
                  <path
                    d="M2.5 15c.35-2.2 1.55-3.4 3.5-3.4s3.15 1.2 3.5 3.4M10.5 15c.35-2.2 1.55-3.4 3.5-3.4s3.15 1.2 3.5 3.4"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            )}
            {/* ⭐ Only show bubbles when the vessel has an active batch */}
{(k.status === "Aktiv" || k.status === "Sekundær" || k.status === "Conditioning") && (
  <FermentationBubbles />
)}


            <div
              className="relative z-10 text-lg font-bold text-green-300 text-center leading-tight line-clamp-2"
            >
              {displayBatchName(k.batchName, `Vessel ${k.nummer}`)}
            </div>


            <span
              className="relative z-10 mt-2 text-center text-xs font-semibold leading-tight text-zinc-400"
            >
              {k.reservation && k.status === "Ledig"
                ? <span className="line-clamp-2 break-words">{k.reservation.name || t("Unnamed recipe")}</span>
                : vesselStageLabel(k, t)}
            </span>
            {k.reservation && (
              <span className="relative z-10 mt-1 text-center text-xs font-semibold leading-tight text-green-200">
                {t("Reserved for {date}").replace("{date}", new Date(`${k.reservation.date}T12:00:00`)
                  .toLocaleDateString(locale, { day: "numeric", month: "short" }).replace(" ", "\u00a0"))}
              </span>
            )}
          </motion.a>
          {selectMode &&
            k.activeBatchId &&
            (k.status === "Aktiv" || k.status === "Sekundær" || k.status === "Conditioning") && (
              <div className="w-full origin-top animate-growIn">
                <button
                  type="button"
                  aria-pressed={moveSourceVesselId === k.id}
                  onClick={() => {
                    setMoveSourceVesselId((current) =>
                      current === k.id ? null : k.id
                    );
                    setPendingMove(null);
                    setSelectedKars([]);
                    setMoveNotice(null);
                  }}
                  className="w-full rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-xs font-semibold text-white/75 shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-white/10 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
                >
                  {moveSourceVesselId === k.id ? t("Cancel move") : t("Move batch")}
                </button>
              </div>
            )}
          </div>
        ))}

        {kar.length < maxVessels && (
          <motion.button
            layout
            transition={{ layout: { duration: 0.22, ease: "easeOut" } }}
            onClick={() => {
              if (!prefersReducedMotion) {
                void Promise.all([
                  addVesselAnimation.start({
                    y: [0, -8, 0, -3, 0],
                    rotate: [0, -3, 3, -2, 0],
                    scale: [1, 1.06, 0.98, 1.02, 1],
                    transition: { duration: 0.62, ease: "easeOut" },
                  }),
                  addVesselPlusAnimation.start({
                    scale: [1, 1.45, 0.8, 1.15, 1],
                    rotate: [0, 90, 180, 270, 360],
                    transition: { duration: 0.62, ease: "easeOut" },
                  }),
                  addVesselSparkleAnimation.start({
                    opacity: [0, 1, 0],
                    scale: [0.4, 1, 0.3],
                    y: [4, -10, -18],
                    transition: { duration: 0.52, ease: "easeOut" },
                  }),
                ]);
              }
              if (selectMode) toggleSelectMode();
              void createKar();
            }}
            animate={addVesselAnimation}
            disabled={creatingKar || kar.length >= maxVessels}
            aria-label={creatingKar ? t("Creating vessel") : t("Create vessel")}
            title={
              kar.length >= maxVessels
                ? `${t("Vessel limit reached")} (${maxVessels})`
                : t("Create vessel")
            }
            className="flex h-32 w-32 items-center justify-center rounded-xl border-0 bg-white/5 p-4 text-3xl font-bold text-white shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-white/10 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
          >
            <motion.span
              aria-hidden="true"
              animate={addVesselPlusAnimation}
              className="relative z-10"
            >
              {creatingKar ? "…" : "+"}
            </motion.span>
            <motion.span
              aria-hidden="true"
              animate={addVesselSparkleAnimation}
              initial={{ opacity: 0, scale: 0.3 }}
              className="pointer-events-none absolute left-7 top-7 text-sm text-green-200"
            >
              ✦
            </motion.span>
            <motion.span
              aria-hidden="true"
              animate={addVesselSparkleAnimation}
              initial={{ opacity: 0, scale: 0.3 }}
              className="pointer-events-none absolute right-7 top-7 text-xs text-white/80"
              style={{ y: 2 }}
            >
              ✦
            </motion.span>
            <motion.span
              aria-hidden="true"
              animate={addVesselSparkleAnimation}
              initial={{ opacity: 0, scale: 0.3 }}
              className="pointer-events-none absolute bottom-7 left-8 text-xs text-white/80"
              style={{ y: 2 }}
            >
              ✦
            </motion.span>
            <motion.span
              aria-hidden="true"
              animate={addVesselSparkleAnimation}
              initial={{ opacity: 0, scale: 0.3 }}
              className="pointer-events-none absolute bottom-7 right-8 text-sm text-green-200"
            >
              ✦
            </motion.span>
          </motion.button>
        )}
      </div>

      <p className="text-center mt-5 opacity-60">
        {t("{count} of {max} vessels").replace("{count}", String(kar.length)).replace("{max}", String(maxVessels))}
      </p>

      <div className="flex justify-center mt-6 mb-6">
        {!selectMode && (
          <button
            onClick={toggleSelectMode}
            className="rounded-lg border border-white/20 bg-white/10 px-6 py-3 font-semibold shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-white/20 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
          >
            {t("Select vessels")}
          </button>
        )}

        {selectMode && (
          <div className="flex flex-col sm:flex-row gap-4">
            <button
              onClick={() => setConfirmDeleteVessels(true)}
              type="button"
              disabled={selectedKars.length === 0}
              className="rounded-lg border border-white/20 bg-white/10 px-6 py-3 font-semibold shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-white/20 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
            >
              {t("Delete selected")}
            </button>

            <button
              onClick={toggleSelectMode}
              className="rounded-lg border border-zinc-500 bg-zinc-700 px-6 py-3 font-semibold shadow-md shadow-black/20 transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-1 hover:bg-zinc-600 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 active:scale-[0.98] active:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
            >
              {t("Cancel")}
            </button>
          </div>
        )}
      </div>

      {sharedKar.length > 0 && (
        <section className="mt-10 border-t border-white/10 pt-8">
          <h2 className="mb-4 text-center text-2xl font-semibold text-green-300">
            {t("Vessels shared with me")}
          </h2>
          <div className="flex flex-wrap justify-center gap-6">
            {sharedKar.map((vessel) => (
              <div key={vessel.id} className="flex w-36 flex-col items-center gap-2">
                <a
                  href={`/kar/${vessel.id}`}
                  className={`relative flex h-36 w-36 flex-col items-center justify-center overflow-hidden rounded-xl border-0 p-3 text-center transition hover:bg-white/10 ${isUnusedVessel(vessel) ? "bg-white/[0.03] [&>*]:opacity-75 hover:[&>*]:opacity-100" : "bg-white/5"} ${vessel.reservation && vessel.status === "Ledig" ? "outline-dashed outline-1 -outline-offset-1 outline-green-400/50" : ""}`}
                >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-0"
                  style={sharedVesselTextureStyle}
                />
                <span
                  title={t("Shared with you")}
                  aria-label={t("Shared with you")}
                  style={sharedVesselIconStyle}
                  className="absolute right-2 top-2 z-20 flex h-6 w-6 items-center justify-center"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    fill="none"
                    className="h-3.5 w-3.5"
                  >
                    <circle cx="6" cy="6" r="2.25" stroke="currentColor" strokeWidth="1.5" />
                    <circle cx="14" cy="6" r="2.25" stroke="currentColor" strokeWidth="1.5" />
                    <path
                      d="M2.5 15c.35-2.2 1.55-3.4 3.5-3.4s3.15 1.2 3.5 3.4M10.5 15c.35-2.2 1.55-3.4 3.5-3.4s3.15 1.2 3.5 3.4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                {(vessel.status === "Aktiv" || vessel.status === "Sekundær" || vessel.status === "Conditioning") && (
                  <FermentationBubbles />
                )}
                <span className="relative z-10 line-clamp-2 text-base font-bold leading-tight text-green-300">
                  {sharedVesselName(vessel)}
                </span>
                <span className="relative z-10 mt-2 text-xs text-zinc-300">
                  {vesselStageLabel(vessel, t)}
                </span>
                {vessel.reservation && (
                  <span className="relative z-10 mt-1 text-xs font-semibold leading-tight text-green-200">
                    {t("Reserved for {date}").replace("{date}", new Date(`${vessel.reservation.date}T12:00:00`)
                      .toLocaleDateString(locale, { day: "numeric", month: "short" }).replace(" ", "\u00a0"))}
                  </span>
                )}
                <span className="relative z-10 mt-1 line-clamp-1 text-xs text-zinc-400">
                  {t("Shared by")} {vessel.ownerUsername}
                </span>
                </a>
                <button
                  type="button"
                  onClick={() => setSharedVesselToLeave(vessel)}
                  className="text-xs text-zinc-400 underline underline-offset-2 transition hover:text-red-300"
                >
                  {t("Leave shared vessel")}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmDeleteVessels}
        title={
          selectedActiveBatches.length > 0
            ? t("Delete vessels and active batches?")
            : t("Delete selected vessels?")
        }
        message={deleteConfirmationMessage}
        confirmLabel={
          selectedActiveBatches.length > 0
            ? t("Delete vessels and batches")
            : t("Delete vessels")
        }
        onConfirm={deleteSelectedKars}
        onCancel={() => setConfirmDeleteVessels(false)}
      />
      <ConfirmDialog
        open={sharedVesselToLeave !== null}
        title={t("Leave shared vessel?")}
        message={
          sharedVesselToLeave
            ? `${t("You will lose access to")} ${sharedVesselName(sharedVesselToLeave)} ${t("shared by")} ${sharedVesselToLeave.ownerUsername}. ${t("The owner can share it with you again later.")}`
            : ""
        }
        confirmLabel={leavingSharedVessel ? t("Leaving…") : t("Leave vessel")}
        onConfirm={leaveSharedVessel}
        onCancel={() => setSharedVesselToLeave(null)}
      />
      <ConfirmDialog
        open={pendingMove !== null}
        title={t("Move batch to this vessel?")}
        message={
          pendingMove
            ? `Move “${
                displayBatchName(
                  kar.find(
                    (vessel) => vessel.id === pendingMove.sourceVesselId
                  )?.batchName,
                  t("active batch")
                )
              }” ${t("from Vessel")} ${
                kar.find(
                  (vessel) => vessel.id === pendingMove.sourceVesselId
                )?.nummer
              } ${t("to Vessel")} ${
                kar.find(
                  (vessel) => vessel.id === pendingMove.targetVesselId
                )?.nummer
              }? ${t("Vessel numbers stay fixed.")}`
            : ""
        }
        confirmLabel={t("Move batch")}
        onConfirm={async () => {
          if (!pendingMove) return false;
          const source = kar.find(
            (vessel) => vessel.id === pendingMove.sourceVesselId
          );
          if (!source?.activeBatchId) {
            setMoveNotice({
              message: t("The source batch is no longer active. Refresh and try again."),
              isError: true,
            });
            return true;
          }
          await moveBatch(
            source.activeBatchId,
            pendingMove.sourceVesselId,
            pendingMove.targetVesselId
          );
          return true;
        }}
        onCancel={() => setPendingMove(null)}
      />

      <DashboardGuide vessels={activeVessels} />

      <style jsx>{`
        @keyframes growIn {
          from {
            opacity: 0;
            transform: scaleY(0);
          }
          to {
            opacity: 1;
            transform: scaleY(1);
          }
        }

        .animate-growIn {
          animation: growIn 220ms ease-out both;
        }

        @keyframes fadeOut {
          0% {
            opacity: 1;
          }
          100% {
            opacity: 0;
          }
        }

        .animate-fadeOut {
          animation: fadeOut 1.5s forwards;
        }

      `}</style>
    </div>
  );
}
