"use client";

import PageLoading from "@/app/components/PageLoading";
import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser as supabase } from "@/lib/supabase/supabaseBrowser";
import dynamic from "next/dynamic";
import * as Actions from "./actions";
import { KarNotesClient } from "./KarNotesClient";
import BatchActivity from "./BatchActivity";
import BrewCamViewer from "./BrewCamViewer";
import BatchTimelapse from "./BatchTimelapse";
import PrintLink from "@/app/components/PrintLink";
import ReplayLink from "@/app/components/ReplayLink";
import EmptyVessel from "./EmptyVessel";
import VesselHero from "./VesselHero";
import VesselSettings from "./VesselSettings";
import MenuOverlay from "@/app/components/MenuOverlay";
import BackButton from "@/app/components/BackButton";
import BatchLabelDesign from "@/app/components/BatchLabelDesign";
import { BatchDevices } from "@/app/components/BrewingDevices";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import SGReadingsList from "@/app/components/SGReadingsList";
import { useUnits } from "@/app/components/Units";
import { isBrewingTemperature } from "@/lib/brewing/temperatures";
import { ebcToHex } from "@/app/components/BeerColorGlass";
import { isKnownRecipeType } from "@/lib/recipes/recipeTypes";
import { brewTypeTone } from "@/lib/brewing/brewTypeColors";
import DatePickerInput from "@/app/components/DatePickerInput";
import BatchReminders from "./BatchReminders";
import PhLog from "./PhLog";
import { VEGETABLES } from "@/lib/recipes/vegetables";
import BatchRecipeCard, { beerSubtypeLabel } from "./BatchRecipeCard";
import ActiveBatchOverview from "./ActiveBatchOverview";
import DryHopPlanner from "./DryHopPlanner";
import ColdCrashCard from "./ColdCrash";
import RackedVolumeInputs from "./RackedVolumeInputs";
import RackVolumeField from "./RackVolumeField";
import { currentVolume } from "@/lib/brewing/batchVolume";
import RaptTemperaturePanel from "./RaptTemperaturePanel";
import BrewDayChecklist from "./BrewDayChecklist";
import QRCode from "qrcode";


import { translateOldRecipe } from "@/lib/translateOldRecipe";
import { UnitInput, UnitSymbol } from "@/app/components/Units";
import BatchEditTypeFields from "./BatchEditTypeFields";
import { formatSecondaryAdditions } from "@/lib/recipes/secondaryAdditions";
import { packagingVolumesExceedTotal } from "@/lib/brewing/packagingVolume";
import {
  translateBatchError,
  translateVesselVisibilityError,
} from "@/lib/i18n/apiErrors";
import RecipeSecondaryFields from "@/app/my-recipes/new/RecipeSecondaryFields";
import VesselActivity from "./VesselActivity";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import SplitBatchPanel from "./SplitBatchPanel";
import ConditioningLog from "./ConditioningLog";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { readBrewProcess } from "@/lib/recipes/brewProcess";
import { useProAccess } from "@/lib/auth/useProAccess";

function BatchChartLoading() {
  const { t, locale } = useTranslation();
  return <p className="text-sm text-white/60">{t("Loading chart…")}</p>;
}

const BatchSGChart = dynamic(
  () => import("@/app/components/BatchSGChart"),
  { ssr: false, loading: () => <BatchChartLoading /> }
);

function localDateValue() {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

export default function KarPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const { t, locale } = useTranslation();
  const hasProAccess = useProAccess();
  const searchParams = useSearchParams();
  const inventoryError = searchParams.get("inventory_error");
  const batchRefreshKey =
    searchParams.get("cancelled") ??
    searchParams.get("racked") ??
    searchParams.get("guide");
  const [openSecondary, setOpenSecondary] = useState(false);
  const [openConditioningActive, setOpenConditioningActive] = useState(false);
  const [openFinish, setOpenFinish] = useState(false);
  const [finishVolumeError, setFinishVolumeError] = useState(false);
  const [openSharedNotes, setOpenSharedNotes] = useState(false);
  const [confirmCancelBatch, setConfirmCancelBatch] = useState(false);
  const cancelBatchFormRef = useRef<HTMLFormElement>(null);
  const cancelBatchConfirmedRef = useRef(false);

  const [user, setUser] = useState<any>(null);
  const [kar, setKar] = useState<any>(null);
  const [isContributor, setIsContributor] = useState(false);
  const [hasSharedContributors, setHasSharedContributors] = useState(false);
  const [activeBatch, setActiveBatch] = useState<any>(null);
  const [historyBatch, setHistoryBatch] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [notesError, setNotesError] = useState("");
  const [visibilityError, setVisibilityError] = useState("");
  const [loading, setLoading] = useState(true);
  const [openEdit, setOpenEdit] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);
  const [editBatchError, setEditBatchError] = useState("");
  const [sgReadings, setSgReadings] = useState<any[]>([]);
  const [canViewSGGraph, setCanViewSGGraph] = useState(false);
  const [sgTemperature, setSgTemperature] = useState("");
  const [temperatureRefreshKey, setTemperatureRefreshKey] = useState(0);
  const { system: unitSystem } = useUnits();
  const [openSG, setOpenSG] = useState(false);
  const [sgValue, setSgValue] = useState("");
  const [sgError, setSgError] = useState("");
  const [sgStatus, setSgStatus] = useState("");
  const [savingSG, setSavingSG] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [karLoading, setKarLoading] = useState(true);
  const [openStyleSelect, setOpenStyleSelect] = useState(false);
  const [freeVessels, setFreeVessels] = useState<any[]>([]);
  const [vesselNumber, setVesselNumber] = useState<number | null>(null);
  const latestSG = sgReadings.length > 0
    ? Number(sgReadings[sgReadings.length - 1].sg)
    : null;

  // The batch is loaded with every column, so a missing field means its migration has not been run.
  const fieldStatus = (fields: string[]) =>
    !activeBatch ? "checking" : fields.every((field) => field in activeBatch) ? "ready" : "unavailable";
  const lifecycleSchemaStatus = fieldStatus([
    "packaged_volume_l", "packaging_method", "bottle_volume_l", "keg_volume_l", "package_count",
    "carbonation_method", "target_carbonation_volumes", "priming_sugar_g", "tasting_notes", "packaged_at",
    "share_outcome_publicly", "share_tasting_notes_publicly", "recipe_id", "recipe_snapshot",
  ]);
  const lifecycleSchemaMessage =
    lifecycleSchemaStatus === "unavailable"
      ? t("Finish & Bottle is unavailable until the batch lifecycle database migration is applied.")
      : "";
  const ratingsSchemaStatus = fieldStatus(["rating"]);
  const conditioningSchemaStatus = fieldStatus(["conditioning_startdate", "conditioning_notes"]);

  const currentAbv =
    activeBatch?.og && latestSG
      ? ((Number(activeBatch.og) - latestSG) * 131.25).toFixed(2)
      : null;

  useEffect(() => {
    // The saved session is enough here: the database checks it with every request.
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
  if (!user) return;

  supabase
    .from("kar")
    .select("*")
    .eq("id", params.id)
    .single()
    .then(({ data }) => {
      setKar(data);
      setKarLoading(false);
    });
}, [user, params.id]);

  useEffect(() => {
    if (!kar || !user || kar.user_id === user.id) {
      setIsContributor(false);
      return;
    }

    supabase
      .from("kar_contributors")
      .select("kar_id")
      .eq("kar_id", kar.id)
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          console.error("Could not verify shared vessel access", error);
          setIsContributor(false);
          return;
        }
        setIsContributor(!!data);
      });
  }, [kar, user]);

  useEffect(() => {
    if (!kar || !user || kar.user_id !== user.id) {
      setHasSharedContributors(false);
      return;
    }

    let active = true;
    fetch(`/api/kar/${encodeURIComponent(kar.id)}/contributors`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        const result: { contributors?: unknown[]; error?: string } = await response.json();
        if (!response.ok) {
          throw new Error(result.error || t("Could not load vessel contributors"));
        }
        if (active) setHasSharedContributors((result.contributors?.length ?? 0) > 0);
      })
      .catch((error) => {
        console.error("Could not check whether vessel is shared", error);
        if (active) setHasSharedContributors(false);
      });

    return () => {
      active = false;
    };
  }, [kar, user, t]);

  // Loaded at the same time as the vessel instead of after it.
  useEffect(() => {
    if (!user) return;
    let active = true;
    setActiveBatch(null);
    supabase
      .from("batches")
      .select("*")
      .eq("aktivt_kar", params.id)
      .in("status", ["Aktiv", "Sekundær", "secondary", "Conditioning"])
      .order("created_at", { ascending: false })
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          console.error("Could not load active batch", error);
          return;
        }
        if (active) setActiveBatch(data);
      });
    return () => {
      active = false;
    };
  }, [user, params.id, batchRefreshKey]);



  useEffect(() => {
    if (!kar) return;
    if (kar.user_id !== user?.id) {
      setVesselNumber(null);
      setFreeVessels([]);
      return;
    }
    (async () => {
      const [{ data: vessels }, { data: busy }] = await Promise.all([
        supabase
          .from("kar")
          .select("id")
          .eq("user_id", kar.user_id)
          .order("created_at", { ascending: true }),
        supabase
          .from("batches")
          .select("aktivt_kar")
          .eq("user_id", kar.user_id)
          .in("status", ["Aktiv", "Sekundær", "secondary", "Conditioning"]),
      ]);
      const numbered = (vessels ?? []).map((v: any, i: number) => ({
        id: v.id,
        nummer: i + 1,
      }));
      const busyIds = new Set((busy ?? []).map((b: any) => b.aktivt_kar));
      setVesselNumber(numbered.find((v) => v.id === kar.id)?.nummer ?? null);
      setFreeVessels(
        activeBatch
          ? numbered.filter((v) => v.id !== kar.id && !busyIds.has(v.id))
          : []
      );
    })();
  }, [kar, activeBatch, user]);

  useEffect(() => {
    if (!kar || activeBatch) return;
    supabase
      .from("batches")
      .select("*")
      .eq("aktivt_kar", kar.id)
      .order("finished_date", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => setHistoryBatch(data));
  }, [kar, activeBatch]);

  const loadBatchNotes = useCallback(async () => {
    if (!activeBatch?.id) {
      return [];
    }

    const { data, error } = await supabase
      .from("batch_notes")
      .select("*")
      .eq("batch_id", activeBatch.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Could not load batch notes", error);
      throw new Error(t("Could not load batch notes."));
    }

    return data ?? [];
  }, [activeBatch?.id, t]);

  useEffect(() => {
    if (!activeBatch?.id) {
      setNotes([]);
      setNotesError("");
      return;
    }

    let active = true;
    loadBatchNotes()
      .then((loadedNotes) => {
        if (!active) return;
        setNotes(loadedNotes);
        setNotesError("");
      })
      .catch(() => {
        if (active) setNotesError(t("Batch notes could not be loaded. Please try again."));
      });
    return () => {
      active = false;
    };
  }, [activeBatch?.id, loadBatchNotes, t]);

  const refreshBatchNotes = useCallback(async () => {
    try {
      setNotes(await loadBatchNotes());
      setNotesError("");
    } catch (error) {
      setNotesError(t("Batch notes could not be refreshed. Please reload the page."));
      throw error;
    }
  }, [loadBatchNotes, t]);

  useEffect(() => {
  if (!activeBatch) return;
    let active = true;
    fetch(`/api/sg?batchId=${encodeURIComponent(activeBatch.id)}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then(async (response) => {
        const result: { readings?: any[]; canViewGraph?: boolean; error?: string } =
          await response.json();
        if (!response.ok) throw new Error(result.error || t("Could not load SG readings"));
        if (active) {
          setCanViewSGGraph(result.canViewGraph === true);
          setSgReadings(result.readings ?? []);
        }
      })
      .catch((error) => {
        console.error("Could not load specific gravity readings", error);
        if (active) setSgError(t("SG readings could not be loaded."));
      });
    return () => {
      active = false;
    };
  }, [activeBatch, t]);

  useEffect(() => {
    if (!activeBatch) return;
    function openGravityFromGuide() {
      if (window.location.hash !== "#sg-log") return;
      setOpenSG(true);
      document.getElementById("sg-log")?.scrollIntoView({ block: "start" });
    }
    openGravityFromGuide();
    window.addEventListener("hashchange", openGravityFromGuide);
    return () => window.removeEventListener("hashchange", openGravityFromGuide);
  }, [activeBatch]);

  // Calendar links point at sections that only exist once the batch has loaded.
  useEffect(() => {
    if (!activeBatch?.id) return;
    const { hash } = window.location;
    if (hash === "#dry-hopping" || hash === "#cold-crash") {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    }
  }, [activeBatch?.id]);


  if (loading) {
  return (
    <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
      <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
        {t("Loading…")}
      </div>
    </PageLoading>
  );
}

  if (!user) {
  if (typeof window !== "undefined") {
    router.replace(`/auth/login?redirect=/kar/${params.id}`);
  }
  return null;
  }

  if (karLoading) {
  return (
    <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
      <h1 className="text-2xl font-bold">{t("Loading...")}</h1>
    </PageLoading>
  );
}

  if (!kar && !karLoading) {
  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 text-white">
      <div className="bg-black/60 backdrop-blur-md p-10 rounded-2xl border border-white/10 text-center max-w-md w-full">
        <h1 className="text-3xl font-bold mb-2">{t("No access")}</h1>
        <p className="opacity-80 mb-6">
          {t("You do not have access to this vessel.")}
        </p>

        <button
  onClick={() => router.push("/dashboard")}
  className="px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg transition"
>
  {t("Go back")}
</button>

      </div>
    </main>
  );
}

  const isOwner = kar.user_id === user.id;
  const canContribute = isOwner || isContributor;
  const hasActive = !!activeBatch;
  // Salted vegetables have a pH log, and no gravity, racking, bottling or splitting.
  const isVegetables = activeBatch?.type === VEGETABLES;

  const hasHistory = !!historyBatch;
  const splitVessels = [
    { id: kar.id, nummer: vesselNumber, isCurrent: true },
    ...freeVessels.map((vessel) => ({
      id: vessel.id,
      nummer: vessel.nummer,
      isCurrent: false,
    })),
  ];

  async function saveBatchChanges(formData: FormData) {
    setSavingBatch(true);
    setEditBatchError("");
    try {
      await Actions.updateBatch(formData);
      setOpenEdit(false);
      window.location.reload();
    } catch (error) {
      console.error("Could not save batch changes", error);
      setEditBatchError(
        error instanceof Error ? error.message : t("Could not save batch changes.")
      );
      setSavingBatch(false);
    }
  }

async function saveSG() {
  if (!activeBatch) return;
  const value = sgValue.trim() ? Number(sgValue) : null;
  const degrees = sgTemperature.trim() ? Number(sgTemperature) : null;
  if (value === null && degrees === null) {
    setSgError(t("Enter a specific gravity, a temperature, or both."));
    return;
  }
  if (value !== null && (!Number.isFinite(value) || value <= 0)) {
    setSgError(t("Enter a valid specific gravity reading."));
    return;
  }
  const temperatureC =
    degrees === null
      ? null
      : Math.round((unitSystem === "imperial" ? ((degrees - 32) * 5) / 9 : degrees) * 100) / 100;
  if (temperatureC !== null && !isBrewingTemperature(temperatureC)) {
    setSgError(t("Enter a valid temperature"));
    return;
  }

  setSavingSG(true);
  setSgError("");
  setSgStatus("");
  try {
    const response = await fetch("/api/sg", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ batchId: activeBatch.id, sg: value, temperatureC }),
    });
    const result: { error?: string; activityWarning?: boolean } = await response.json();
    if (!response.ok) throw new Error(result.error || t("Could not save SG reading"));
    setSgStatus(
      result.activityWarning
        ? t("Gravity reading saved, but the activity timeline could not be updated.")
        : value === null
          ? t("Temperature saved.")
          : t("Specific gravity reading saved.")
    );
    setSgTemperature("");
    if (value === null) {
      setTemperatureRefreshKey((key) => key + 1);
      return;
    }

    const readingsResponse = await fetch(
      `/api/sg?batchId=${encodeURIComponent(activeBatch.id)}`,
      { credentials: "include", cache: "no-store" }
    );
    const readingsResult: {
      readings?: any[];
      canViewGraph?: boolean;
      error?: string;
    } =
      await readingsResponse.json();
    if (!readingsResponse.ok) {
      throw new Error(readingsResult.error || t("Could not load SG readings"));
    }

    setSgValue("");
    setCanViewSGGraph(readingsResult.canViewGraph === true);
    setSgReadings(readingsResult.readings ?? []);
  } catch (error) {
    console.error("Could not save specific gravity reading", error);
    setSgError(t("Could not save this reading. Please try again."));
  } finally {
    setSavingSG(false);
  }
}


  // ⭐ NEW: Toggle visibility for this vessel
async function toggleVisibility() {
  const newValue = !kar.is_public;
  setVisibilityError("");
  try {
    const form = new FormData();
    form.append("id", kar.id);
    form.append("is_public", String(newValue));

    const response = await fetch("/api/kar/visibility", {
      method: "POST",
      body: form,
    });
    const result: { error?: string; is_public?: boolean } = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Failed to update visibility");
    }
    if (typeof result.is_public !== "boolean") {
      throw new Error("Could not update vessel visibility. Please try again.");
    }

    setKar((prev: any) => ({ ...prev, is_public: result.is_public }));
  } catch (error) {
    console.error("Could not update vessel visibility", error);
    setVisibilityError(
      error instanceof Error &&
        !(error instanceof TypeError) &&
        !(error instanceof SyntaxError)
        ? translateVesselVisibilityError(error.message, t)
        : t("Could not update vessel visibility. Please try again.")
    );
  }
}

const mergeBatchChanges = (changes: object) =>
  setActiveBatch((current: any) =>
    current?.id === activeBatch?.id ? { ...current, ...changes } : current
  );

const dryHopSection = activeBatch && canContribute ? (
  <div id="dry-hopping" className="scroll-mt-6">
    <DryHopPlanner
      batch={activeBatch}
      ownsBatch={activeBatch.user_id === user.id}
      showColdCrash={activeBatch.status !== "Conditioning"}
      onChange={mergeBatchChanges}
    />
  </div>
) : null;

async function showVesselQr() {
  setShowQR(true);

  const url = `https://batchlogg.com/kar/${kar.id}`;

  // Generer ren QR som PNG
  const png = await QRCode.toDataURL(url, {
    width: 600,
    margin: 2,
    color: {
      dark: "#000000",
      light: "#ffffff"
    }
  });

  setQrPng(png);
}

const vesselTitle = vesselNumber ? `${t("Vessel")} ${vesselNumber}` : isOwner ? t("Vessel") : t("Shared vessel");

// Beer and braggot show their own colour when the EBC is known. Everything else uses the colour of its brew type.
const beerColor = ["Beer", "Braggot"].includes(activeBatch?.type) && Number(activeBatch.ebc) > 0 ? ebcToHex(Number(activeBatch.ebc)) : null;


  return (
    <main className="min-h-screen px-6 py-12 text-white flex justify-center">
      <div className="bg-black/60 backdrop-blur-md p-8 rounded-xl w-full max-w-3xl border border-white/10">

        {/* Top bar */}
        <div className="flex items-center justify-between mb-6">
          <BackButton href="/dashboard" />

          <MenuOverlay current="kar" />
        </div>
      

{showQR && (
  <div
    className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-10 z-50"
    onClick={() => setShowQR(false)}
  >
    <div
      className="bg-black/60 p-6 rounded-xl border border-white/10 text-center"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="text-xl font-semibold mb-4">{t("QR code for this vessel")}</h2>

      <div className="mx-auto" style={{ width: "80vw", maxWidth: "600px" }}>
        <div style={{ position: "relative", width: "100%", paddingBottom: "100%" }}>
          <div style={{ position: "absolute", inset: 0 }}>
            {qrPng && (
              <img
                src={qrPng}
                alt={t("QR code")}
                className="p-4 bg-black/40 rounded-xl border border-white/10 w-full h-full object-contain"
              />
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-4 mt-6">

        {/* PC only */}
        <button
          onClick={() => {
            if (!qrPng) return;

            const link = document.createElement("a");
            link.href = qrPng;
            link.download = `kar-${kar.id}-qr.png`;
            link.click();
          }}
          className="hidden md:block px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold w-40 text-center"
        >
          {t("Download PNG")}
        </button>

        <button
          onClick={() => setShowQR(false)}
          className="px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold w-40 text-center"
        >
          {t("Close")}
        </button>
      </div>
    </div>
  </div>
)}

{activeBatch && (
  <VesselHero
    status={
      activeBatch.status === "Conditioning"
        ? t("Conditioning")
        : ["Sekundær", "secondary"].includes(activeBatch.status)
          ? t("Secondary fermentation")
          : t(isVegetables ? "Fermenting" : "Primary fermentation")
    }
    title={vesselTitle}
    titleAction={isOwner && (
      <a
        href="#vessel-settings"
        onClick={(event) => {
          // Without a new address, so the back button still leaves the page.
          event.preventDefault();
          const settings = document.getElementById("vessel-settings");
          settings?.focus({ preventScroll: true });
          settings?.scrollIntoView({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          });
        }}
        aria-label={t("Vessel settings")}
        title={t("Vessel settings")}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/65 transition hover:bg-white/10 hover:text-white"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </a>
    )}
    batchName={activeBatch.name || t("Unnamed batch")}
    brewType={{
      label: isKnownRecipeType(activeBatch.type) ? t(activeBatch.type) : activeBatch.type || t("Other"),
      detail: beerSubtypeLabel(activeBatch, t),
      icon: brewTypeTone(activeBatch.type).icon,
      color: brewTypeTone(activeBatch.type).light,
    }}
    liquidColor={beerColor ? { light: beerColor, dark: beerColor } : brewTypeTone(activeBatch.type)}
  >
    {canContribute && (
      <>
        <ReplayLink batchId={String(activeBatch.id)} text={t("Replay the batch so far")} large />
        <PrintLink kind="batch" id={String(activeBatch.id)} sheet="brew-day"
          className="inline-flex min-h-11 items-center rounded-lg border border-white/20 bg-black/50 px-4 py-2 text-sm font-semibold transition hover:bg-white/10" />
        <BatchTimelapse
          key={activeBatch.id}
          batchId={String(activeBatch.id)}
          batchName={activeBatch.name || t("Unnamed batch")}
        />
      </>
    )}
  </VesselHero>
)}

{inventoryError && (
  <p role="alert" className="mb-6 rounded-lg border border-amber-400/40 bg-amber-950/40 p-3 text-center text-amber-200">
    {inventoryError}
  </p>
)}

{activeBatch && hasProAccess && (
  <BrewCamViewer batchId={String(activeBatch.id)} canChoose={canContribute} />
)}

{activeBatch && hasProAccess && canContribute && (
  <BatchDevices batchId={String(activeBatch.id)} />
)}

        {/* EMPTY VESSEL */}
        {!activeBatch && (
          <EmptyVessel
            vesselId={String(kar.id)}
            title={vesselTitle}
            isOwner={isOwner}
            onStart={() => setOpenStyleSelect(true)}
          />
        )}

{openStyleSelect && (
  <div
    className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50"
    onClick={() => setOpenStyleSelect(false)}
  >
    <div
      className="bg-black/60 p-6 rounded-xl border border-white/10 w-full max-w-md"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 className="text-2xl font-bold text-center mb-6">{t("Choose batch type")}</h2>

      <div className="flex flex-col gap-4">
        <Link
          href={`/my-recipes?vessel=${encodeURIComponent(kar.id)}`}
          className="rounded-lg border border-green-500/60 bg-green-700/30 px-4 py-3 text-center font-semibold text-green-100 hover:bg-green-700/50"
        >
          {t("Start from a saved recipe")}
        </Link>
        {["Mead", "Beer", "Cider", "Wine", "Hard Seltzer", "Braggot", VEGETABLES, "Other"].map((type) => (
          <button
            key={type}
            onClick={() => {
              router.push(`/kar/${kar.id}/new/${type.toLowerCase()}`);
            }}
            className="px-4 py-3 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold"
          >
            {t(type)}
          </button>
        ))}
      </div>

      <button
        onClick={() => setOpenStyleSelect(false)}
        className="mt-8 w-full px-4 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold"
      >
        {t("Cancel")}
      </button>
    </div>
  </div>
)}


{/* SECONDARY FERMENTATION */}
{hasActive && ["Sekundær", "secondary"].includes(activeBatch?.status) && (
  <>
    <div className="p-4 bg-white/10 border border-white/20 rounded-xl mb-10">

      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xl font-bold text-green-300">
          {activeBatch.name}
        </h3>

        {canContribute && (
          <button
            type="button"
            onClick={() => setOpenEdit(!openEdit)}
            className="font-semibold text-green-300 cursor-pointer"
          >
            {t("Edit batch")}
          </button>
        )}
      </div>

      {/* Edit form */}
      {openEdit && (
        <div className="p-4 bg-white/5 border border-white/10 rounded-lg mb-4">
          <form action={saveBatchChanges} className="flex flex-col gap-4">
            <input type="hidden" name="batch_id" value={activeBatch.id} />
            <input type="hidden" name="kar_id" value={kar.id} />

            {/* Common fields */}
            <label className="font-semibold">
              {activeBatch.type === "Beer" &&
              activeBatch.beer_subtype !== "all_grain"
                ? t("Batch / kit name")
                : t("Batch name")}
            </label>
            <input name="name" defaultValue={activeBatch.name}
              required
              className="p-3 rounded bg-black/40 border border-white/20" />

            {activeBatch.type === "Other" && (
              <div>
                <label htmlFor="edit-other-style" className="font-semibold">
                  {t("Style or type (optional)")}
                </label>
                <input
                  id="edit-other-style"
                  name="other_style"
                  defaultValue={activeBatch.other_style ?? ""}
                  maxLength={80}
                  placeholder={t("Example: Kombucha")}
                  className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3"
                />
              </div>
            )}

            <label className="font-semibold">
              {t("Volume")} (<UnitSymbol kind="volume" />)
            </label>
            <UnitInput
              kind="volume"
              name="volume_l"
              defaultValue={String(activeBatch.volume_l ?? "")}
              required
              className="p-3 rounded bg-black/40 border border-white/20"
            />
            <RackedVolumeInputs batch={activeBatch} />

            <label className="font-semibold">{t("Start date")}</label>
            <DatePickerInput name="startdato" type="date"
              defaultValue={activeBatch.startdato.split("T")[0]}
              required
              className="p-3 rounded bg-black/40 border border-white/20" />

            <label className="font-semibold">{t("Original Gravity (OG)")}</label>
            <input name="og" type="number" step="0.001"
              defaultValue={activeBatch.og}
              required
              className="p-3 rounded bg-black/40 border border-white/20" />

            <BatchEditTypeFields batch={activeBatch} />

            <RecipeSecondaryFields
              defaultValue={activeBatch.secondary_additions}
              defaultNotes={activeBatch.secondary_notes}
              defaultEnabled
              showToggle={false}
              includeHadSecondaryField={false}
            />

            {editBatchError && (
              <p role="alert" className="text-sm text-amber-300">{translateBatchError(editBatchError, t)}</p>
            )}
            <button disabled={savingBatch} className="px-4 py-3 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:opacity-50">
              {savingBatch ? t("Saving…") : t("Save changes")}
            </button>
          </form>
        </div>
      )}

      

      <ActiveBatchOverview batch={activeBatch} />
      {hasProAccess && <RaptTemperaturePanel batchId={String(activeBatch.id)} />}
      <div id="batch-recipe" className="scroll-mt-6">
        <BatchRecipeCard batch={activeBatch} />
      </div>
      {dryHopSection}
      <section className="mb-5 mt-5 rounded-xl border border-white/10 bg-white/[0.04] p-5">
        <h3 className="mb-3 text-lg font-semibold text-green-300">{t("Secondary fermentation")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-white/10 bg-black/20 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-white/50">{t("Racked on")}</p>
            <p className="mt-1 font-medium text-white">
              {new Date(activeBatch.secondary_startdate).toLocaleDateString("en-US")}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/20 p-4 sm:col-span-2">
            <p className="text-xs font-medium uppercase tracking-wide text-white/50">{t("Additions")}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-white/85">
              {activeBatch.secondary_additions
                ? formatSecondaryAdditions(activeBatch.secondary_additions)
                : t("No secondary additions recorded.")}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/20 p-4 sm:col-span-2">
            <p className="text-xs font-medium uppercase tracking-wide text-white/50">{t("Notes")}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-white/85">
              {activeBatch.secondary_notes?.trim() || t("No secondary notes recorded.")}
            </p>
          </div>
        </div>
      </section>
      <BrewDayChecklist
        batchId={String(activeBatch.id)}
        batchType={activeBatch.type}
        beerSubtype={activeBatch.beer_subtype}
        batchName={activeBatch.name}
        boilMinutes={activeBatch.boil_time}
        brewProcess={activeBatch.brew_process}
        isSecondary
      />
      {activeBatch.recipe_id && (
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
          <Link
            href={`/my-recipes/${encodeURIComponent(activeBatch.recipe_id)}`}
            className="text-sm font-semibold text-amber-200 underline underline-offset-4"
          >
            {t("View source recipe")}
          </Link>
          <Link
            href={`/my-recipes?start=${encodeURIComponent(activeBatch.recipe_id)}`}
            className="text-sm font-semibold text-amber-200 underline underline-offset-4"
          >
            {t("Brew this recipe again")}
          </Link>
        </div>
      )}
      <p className="mt-4 text-sm text-white/50">
        {t("Created")}: {new Date(activeBatch.created_at).toLocaleDateString(locale)}
      </p>
    </div>
  </>
)}

{/* CONDITIONING */}
{hasActive && activeBatch?.status === "Conditioning" && (
  <>
    <div className="mb-10 rounded-xl border border-white/20 bg-white/10 p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xl font-bold text-green-300">{activeBatch.name}</h3>
        {canContribute && (
          <button
            type="button"
            onClick={() => setOpenEdit(!openEdit)}
            className="cursor-pointer font-semibold text-green-300"
          >
            {t("Edit batch")}
          </button>
        )}
      </div>
      {openEdit && (
        <div className="mb-4 rounded-lg border border-white/10 bg-white/5 p-4">
          <form action={saveBatchChanges} className="flex flex-col gap-4">
            <input type="hidden" name="batch_id" value={activeBatch.id} />
            <input type="hidden" name="kar_id" value={kar.id} />
            <label className="font-semibold">
              {activeBatch.type === "Beer" &&
              activeBatch.beer_subtype !== "all_grain"
                ? t("Batch / kit name")
                : t("Batch name")}
            </label>
            <input name="name" defaultValue={activeBatch.name} required className="rounded border border-white/20 bg-black/40 p-3" />
            {activeBatch.type === "Other" && (
              <div>
                <label htmlFor="edit-other-style" className="font-semibold">
                  {t("Style or type (optional)")}
                </label>
                <input
                  id="edit-other-style"
                  name="other_style"
                  defaultValue={activeBatch.other_style ?? ""}
                  maxLength={80}
                  placeholder={t("Example: Kombucha")}
                  className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3"
                />
              </div>
            )}
            <label className="font-semibold">
              {t("Volume")} (<UnitSymbol kind="volume" />)
            </label>
            <UnitInput kind="volume" name="volume_l" defaultValue={String(activeBatch.volume_l ?? "")} required className="rounded border border-white/20 bg-black/40 p-3" />
            <RackedVolumeInputs batch={activeBatch} />
            <label className="font-semibold">{t("Start date")}</label>
            <DatePickerInput name="startdato" type="date" defaultValue={activeBatch.startdato.split("T")[0]} required className="rounded border border-white/20 bg-black/40 p-3" />
            <label className="font-semibold">{t("Original Gravity (OG)")}</label>
            <input name="og" type="number" step="0.001" defaultValue={activeBatch.og} required className="rounded border border-white/20 bg-black/40 p-3" />
            <BatchEditTypeFields batch={activeBatch} />
            <RecipeSecondaryFields defaultValue={activeBatch.secondary_additions} defaultNotes={activeBatch.secondary_notes} defaultEnabled showToggle={false} includeHadSecondaryField={false} />
            {editBatchError && <p role="alert" className="text-sm text-amber-300">{translateBatchError(editBatchError, t)}</p>}
            <button disabled={savingBatch} className="rounded-lg border border-green-500 bg-green-700 px-4 py-3 font-semibold hover:bg-green-600 disabled:opacity-50">
              {savingBatch ? t("Saving…") : t("Save changes")}
            </button>
          </form>
        </div>
      )}
      <ActiveBatchOverview batch={activeBatch} secondary />
      <div id="batch-recipe" className="scroll-mt-6">
        <BatchRecipeCard batch={activeBatch} />
      </div>
      {dryHopSection}
      <section className="mb-5 mt-5 rounded-xl border border-white/10 bg-white/[0.04] p-5">
        <h3 className="mb-3 text-lg font-semibold text-green-300">{t("Conditioning started")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-white/10 bg-black/20 p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-white/50">{t("Racked on")}</p>
            <p className="mt-1 font-medium text-white">
              {activeBatch.conditioning_startdate
                ? new Date(activeBatch.conditioning_startdate).toLocaleDateString("en-US")
                : t("Date not recorded")}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/20 p-4 sm:col-span-2">
            <p className="text-xs font-medium uppercase tracking-wide text-white/50">{t("Initial notes")}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-white/85">
              {activeBatch.conditioning_notes?.trim() || t("No conditioning notes recorded.")}
            </p>
          </div>
        </div>
      </section>
      {canContribute && (
        <ColdCrashCard
          key={activeBatch.id}
          batch={activeBatch}
          ownsBatch={activeBatch.user_id === user.id}
          onChange={mergeBatchChanges}
        />
      )}
      {conditioningSchemaStatus === "ready" ? (
        <ConditioningLog
          batchId={String(activeBatch.id)}
          karId={String(kar.id)}
          canContribute={canContribute}
        />
      ) : (
        <p role={conditioningSchemaStatus === "unavailable" ? "alert" : undefined} className="mb-5 text-sm text-amber-200">
          {conditioningSchemaStatus === "checking"
            ? t("Checking conditioning activity storage…")
            : t("Conditioning activity is unavailable until the conditioning database migration is applied.")}
        </p>
      )}
      {activeBatch.recipe_id && (
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
          <Link href={`/my-recipes/${encodeURIComponent(activeBatch.recipe_id)}`} className="text-sm font-semibold text-amber-200 underline underline-offset-4">
            {t("View source recipe")}
          </Link>
          <Link href={`/my-recipes?start=${encodeURIComponent(activeBatch.recipe_id)}`} className="text-sm font-semibold text-amber-200 underline underline-offset-4">
            {t("Brew this recipe again")}
          </Link>
        </div>
      )}
    </div>
  </>
)}


{/* PRIMARY FERMENTATION */}
{hasActive && activeBatch?.status === "Aktiv" && (
  <>
    <div className="p-4 bg-white/10 border border-white/20 rounded-xl mb-10">

      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xl font-bold text-green-300">
          {activeBatch.name}
        </h3>

        {canContribute && (
          <button
            type="button"
            onClick={() => setOpenEdit(!openEdit)}
            className="font-semibold text-green-300 cursor-pointer"
          >
            {t("Edit batch")}
          </button>
        )}
      </div>


      {/* Edit form */}
      {openEdit && (
        <div className="p-4 bg-white/5 border border-white/10 rounded-lg mb-4">
          <form action={saveBatchChanges} className="flex flex-col gap-4">
            <input type="hidden" name="batch_id" value={activeBatch.id} />
            <input type="hidden" name="kar_id" value={kar.id} />
      
            {/* COMMON FIELDS */}
            <label className="font-semibold">
              {activeBatch.type === "Beer" &&
              activeBatch.beer_subtype !== "all_grain"
                ? t("Batch / kit name")
                : t("Batch name")}
            </label>
            <input
              name="name"
              defaultValue={activeBatch.name}
              required
              className="p-3 rounded bg-black/40 border border-white/20"
            />

            {activeBatch.type === "Other" && (
              <div>
                <label htmlFor="edit-other-style" className="font-semibold">
                  {t("Style or type (optional)")}
                </label>
                <input
                  id="edit-other-style"
                  name="other_style"
                  defaultValue={activeBatch.other_style ?? ""}
                  maxLength={80}
                  placeholder={t("Example: Kombucha")}
                  className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3"
                />
              </div>
            )}
      
            <label className="font-semibold">
              {t("Volume")} (<UnitSymbol kind="volume" />)
            </label>
            <UnitInput
              kind="volume"
              name="volume_l"
              defaultValue={String(activeBatch.volume_l ?? "")}
              required
              className="p-3 rounded bg-black/40 border border-white/20"
            />
      
            <label className="font-semibold">{t("Start date")}</label>
            <DatePickerInput
              name="startdato"
              type="date"
              defaultValue={activeBatch.startdato.split("T")[0]}
              required
              className="p-3 rounded bg-black/40 border border-white/20"
            />
      
            {!isVegetables && (
              <>
                <label className="font-semibold">{t("Original Gravity (OG)")}</label>
                <input
                  name="og"
                  type="number"
                  step="0.001"
                  defaultValue={activeBatch.og}
                  required
                  className="p-3 rounded bg-black/40 border border-white/20"
                />
              </>
            )}

            <BatchEditTypeFields batch={activeBatch} />

            {editBatchError && (
              <p role="alert" className="text-sm text-amber-300">{translateBatchError(editBatchError, t)}</p>
            )}
            <button disabled={savingBatch} className="px-4 py-3 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:opacity-50">
              {savingBatch ? t("Saving…") : t("Save changes")}
            </button>
          </form>
        </div>
      )}
      
      <ActiveBatchOverview batch={activeBatch} />
      <div id="batch-recipe" className="scroll-mt-6">
        <BatchRecipeCard batch={activeBatch} />
      </div>
      {dryHopSection}
      <BrewDayChecklist
        batchId={String(activeBatch.id)}
        batchType={activeBatch.type}
        beerSubtype={activeBatch.beer_subtype}
        batchName={activeBatch.name}
        boilMinutes={activeBatch.boil_time}
        brewProcess={activeBatch.brew_process}
      />
      {activeBatch.recipe_id && (
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
          <Link
            href={`/my-recipes/${encodeURIComponent(activeBatch.recipe_id)}`}
            className="text-sm font-semibold text-amber-200 underline underline-offset-4"
          >
            {t("View source recipe")}
          </Link>
          <Link
            href={`/my-recipes?start=${encodeURIComponent(activeBatch.recipe_id)}`}
            className="text-sm font-semibold text-amber-200 underline underline-offset-4"
          >
            {t("Brew this recipe again")}
          </Link>
        </div>
      )}
      <p className="mt-4 text-sm text-white/50">
        {t("Created")}: {new Date(activeBatch.created_at).toLocaleDateString(locale)}
      </p>
    </div>
    </>
  )}



    {/* Rack to secondary */}
{hasActive && canContribute && !isVegetables && activeBatch.status === "Aktiv" && (
  <div className="mt-6 rounded-lg border border-white/10 bg-white/5 p-4">
    <div className="flex w-full items-center justify-between gap-3 font-semibold text-green-300">
      <span className="text-lg">{t("Rack to secondary")}</span>
      <ExpandArrowButton
        expanded={openSecondary}
        label={t("Rack to secondary")}
        controls="rack-to-secondary-content"
        onClick={() => setOpenSecondary((open) => !open)}
      />
    </div>
    <div
      id="rack-to-secondary-content"
      className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
        openSecondary ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
      }`}
    >
      <div className="overflow-hidden">
        <form action={Actions.moveToSecondary} className="mt-4 flex flex-col gap-4">
          <input type="hidden" name="batch_id" value={activeBatch.id} />
          <input type="hidden" name="kar_id" value={kar.id} />
          <RackVolumeField key={activeBatch.id} name="secondary_volume_l" available={currentVolume(activeBatch)} />
          <RecipeSecondaryFields
            defaultEnabled
            showToggle={false}
            includeHadSecondaryField={false}
          />
          <button className="rounded-lg border border-green-500 bg-green-700 px-4 py-3 font-semibold hover:bg-green-600">
            {t("Confirm rack to secondary")}
          </button>
        </form>
      </div>
    </div>
  </div>
)}

    {/* Rack to conditioning */}
{hasActive && canContribute && !isVegetables && ["Aktiv", "Sekundær", "secondary"].includes(activeBatch.status) && (
  <div className="mt-6 bg-white/5 border border-white/10 rounded-lg p-4">
    <div className="flex w-full items-center justify-between gap-3 font-semibold text-green-300">
      <span className="text-lg">{t("Rack to conditioning")}</span>
      <ExpandArrowButton
        expanded={openConditioningActive}
        label={t("Rack to conditioning")}
        controls="rack-to-conditioning-content"
        onClick={() => setOpenConditioningActive((open) => !open)}
      />
    </div>

    <div
      id="rack-to-conditioning-content"
      className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
        openConditioningActive ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
      }`}
    >
      <div className="overflow-hidden">
        {conditioningSchemaStatus === "ready" ? (
          <form
            action={Actions.rackToConditioning}
            className="mt-4 flex flex-col gap-4"
          >
            <input type="hidden" name="batch_id" value={activeBatch.id} />
            <input type="hidden" name="kar_id" value={kar.id} />
            <p className="text-sm text-white/70">
              {t("Move directly from primary fermentation, or after optional secondary fermentation, into conditioning.")}
            </p>
            <RackVolumeField key={activeBatch.id} name="conditioning_volume_l" available={currentVolume(activeBatch)} />
            <label className="flex w-full flex-col gap-2 text-sm font-medium">
              {t("Conditioning start date")}
              <DatePickerInput
                name="conditioning_startdate"
                type="date"
                required
                defaultValue={localDateValue()}
                className="w-full rounded border border-white/20 bg-black/40 p-3"
              />
            </label>
            <input
              type="hidden"
              name="timezone_offset_minutes"
              value={new Date().getTimezoneOffset()}
            />
            <label className="flex flex-col gap-2 text-sm font-medium">
              {t("Conditioning notes (optional)")}
              <PublicMentionTextarea
                name="conditioning_notes"
                maxLength={3000}
                rows={8}
                className="w-full resize-y rounded border border-white/20 bg-black/40 p-3"
                placeholder={t("Record your conditioning plan, observations, or anything you want to remember.")}
              />
            </label>
            <button className="rounded-lg border border-green-500 bg-green-700 px-4 py-3 font-semibold hover:bg-green-600">
              {t("Move batch to conditioning")}
            </button>
          </form>
        ) : (
          <p role="status" className="mt-4 text-sm text-amber-200">
            {conditioningSchemaStatus === "checking"
              ? t("Checking conditioning storage…")
              : t("Conditioning is unavailable until the conditioning database migration is applied.")}
          </p>
        )}
      </div>
    </div>
  </div>
)}


        

{isVegetables && canContribute && (
  <PhLog key={`ph-${activeBatch.id}`} batch={activeBatch} karId={String(kar.id)} notes={notes} onSaved={refreshBatchNotes} />
)}

           {hasActive && canContribute && !isVegetables && (
  <div id="sg-log" className="scroll-mt-6 bg-white/5 border border-white/10 rounded-lg p-4 mt-6 mb-6">
               <div className="flex w-full items-center justify-between gap-3 font-semibold text-green-300">
      <span className="text-lg">{t("Gravity & temperature")}</span>
      <ExpandArrowButton
        expanded={openSG}
        label={t("Gravity & temperature")}
        controls="specific-gravity-content"
        onClick={() => setOpenSG((open) => !open)}
      />
    </div>

    <div
      id="specific-gravity-content"
      className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
        openSG ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
      }`}
    >
      <div className="overflow-hidden">

        {/* SG input */}
        <div className="mt-4 flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-white/75">
              {t("Specific gravity")}
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={sgValue}
                onChange={(e) => {
                  setSgValue(e.target.value);
                  setSgError("");
                  setSgStatus("");
                }}
                placeholder={t("Enter SG")}
                className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3 text-base text-white"
              />
            </label>
            <label className="block text-sm text-white/75">
              {t("Temperature")} ({unitSystem === "imperial" ? "°F" : "°C"}, {t("optional")})
              <input
                type="number"
                step="0.1"
                value={sgTemperature}
                onChange={(e) => {
                  setSgTemperature(e.target.value);
                  setSgError("");
                  setSgStatus("");
                }}
                className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3 text-base text-white"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={saveSG}
            disabled={savingSG}
            className="px-4 py-3 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:cursor-wait disabled:opacity-60"
          >
            {savingSG ? t("Saving…") : t("Save reading")}
          </button>
          {sgError && <p role="alert" className="text-sm text-red-300">{sgError}</p>}
          {sgStatus && <p role="status" className="text-sm text-green-200">{sgStatus}</p>}
        </div>

        {sgReadings.length > 0 && (
          <>
            {!canViewSGGraph && (
              <section
                aria-label={t("Saved specific gravity readings")}
                className="mt-6 rounded-lg border border-white/10 bg-black/30 p-4"
              >
                <h3 className="mb-3 font-semibold text-green-300">{t("Recorded readings")}</h3>
                <SGReadingsList
                  batchId={String(activeBatch.id)}
                  refreshKey={temperatureRefreshKey}
                  readings={[...sgReadings].reverse()}
                  onDeleted={(readingId) =>
                    setSgReadings((current) =>
                      current.filter((reading) => reading.id !== readingId)
                    )
                  }
                />
              </section>
            )}

            <section className="mt-6" aria-label={t("SG development graph")}>
              <h3 className="mb-3 text-xl font-bold text-green-300">
                {t("Development graph")}
              </h3>
              {canViewSGGraph ? (
                <div className="rounded-lg border border-white/10 bg-black/40 p-4">
                  <BatchSGChart
                    batchId={String(activeBatch.id)}
                    refreshKey={temperatureRefreshKey}
                    readings={sgReadings}
                    onDeleted={(readingId) =>
                      setSgReadings((current) =>
                        current.filter((reading) => reading.id !== readingId)
                      )
                    }
                  />
                  {currentAbv && (
                    <p className="mt-4 text-center text-lg font-semibold text-green-300">
                      {t("Current ABV")}: {currentAbv}%
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center">
                  <p className="text-sm text-white/75">
                    {t("SG readings are saved on every plan. The development graph and current ABV are part of Premium.")}
                  </p>
                  <a href="/premium" className="mt-2 inline-block text-green-200 underline">
                    {t("Explore Premium")}
                  </a>
                </div>
              )}
            </section>
          </>
        )}
        </div>
    </div>
  </div>
)}

{/* Finish and bottle the batch */}
{canContribute && hasActive && (
  <div id="finish-batch" className="scroll-mt-6 bg-white/5 border border-white/10 rounded-lg p-4 mt-6">
    <div className="flex w-full items-center justify-between gap-3 font-semibold text-green-300">
      <span className="text-lg">{t(isVegetables ? "Finish batch" : "Finish & Bottle")}</span>
      <ExpandArrowButton
        expanded={openFinish}
        label={t(isVegetables ? "Finish batch" : "Finish and bottle batch")}
        controls="finish-batch-content"
        onClick={() => setOpenFinish((open) => !open)}
      />
    </div>

    <div
      id="finish-batch-content"
      className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
        openFinish ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
      }`}
    >
      <div className="overflow-hidden">
        <form
          action={Actions.finishBatch}
          onInput={() => setFinishVolumeError(false)}
          onSubmit={(event) => {
            const formData = new FormData(event.currentTarget);
            const total = Number(formData.get("packaged_volume_l"));
            const bottled = String(formData.get("bottle_volume_l") ?? "");
            const kegged = String(formData.get("keg_volume_l") ?? "");
            if (packagingVolumesExceedTotal(
              total,
              bottled === "" ? null : Number(bottled),
              kegged === "" ? null : Number(kegged)
            )) {
              event.preventDefault();
              setFinishVolumeError(true);
            }
          }}
          className="mt-4 flex flex-col gap-4"
        >
          <input type="hidden" name="batch_id" value={activeBatch.id} />
          <input type="hidden" name="kar_id" value={kar.id} />

          <p className="text-sm text-white/70">
            {t(isVegetables
              ? "Finish the batch when it tastes right and move it to the fridge. How it turned out is saved with the batch."
              : "Record how you bottled or stored this batch and how it turned out. These details will be saved with the finished batch.")}
          </p>
          {lifecycleSchemaMessage && (
            <p role="alert" className="text-sm text-amber-300">
              {lifecycleSchemaMessage}
            </p>
          )}

          {!isVegetables && (
            <input
              type="number"
              step="0.001"
              name="fg"
              aria-label={t("Final Gravity (FG)")}
              placeholder={t("Final Gravity (FG)")}
              className="p-3 rounded bg-black/40 border border-white/20"
              required
            />
          )}

          {isOwner && ratingsSchemaStatus === "ready" ? (
            <label className="flex flex-col gap-2 text-sm font-medium">
              {t("Your batch rating")}
              <select
                name="rating"
                defaultValue=""
                className="rounded border border-white/20 bg-black/40 p-3"
              >
                <option value="">{t("Not rated")}</option>
                {[1, 2, 3, 4, 5].map((rating) => (
                  <option key={rating} value={rating}>{rating} / 5</option>
                ))}
              </select>
              <span className="text-xs text-white/55">
                {t("Rate this batch from 1 to 5 to include it in your personal insights.")}
              </span>
            </label>
          ) : isOwner && ratingsSchemaStatus === "unavailable" ? (
            <p className="text-sm text-amber-200">
              {t("Batch ratings are unavailable until the rating database migration is applied.")}
            </p>
          ) : null}

          {isVegetables ? (
            <>
              <input type="hidden" name="packaged_volume_l" value={currentVolume(activeBatch) ?? ""} />
              <input type="hidden" name="packaging_method" value="Jars" />
              <label className="flex flex-col gap-2 text-sm font-medium">
                {t("Number of jars (optional)")}
                <input name="package_count" type="number" min="1" step="1" className="p-3 rounded bg-black/40 border border-white/20" />
              </label>
            </>
          ) : (
          <>
          <label className="flex flex-col gap-2 text-sm font-medium">
            {t("Total finished volume")} (<UnitSymbol kind="volume" />)
            <UnitInput
              kind="volume"
              name="packaged_volume_l"
              aria-describedby={finishVolumeError ? "finish-volume-error" : undefined}
              aria-invalid={finishVolumeError}
              min="0.01"
              step="0.01"
              required
              className="p-3 rounded bg-black/40 border border-white/20"
            />
          </label>

          <label className="flex flex-col gap-2 text-sm font-medium">
            {t("Bottling or storage method")}
            <select
              name="packaging_method"
              defaultValue=""
              required
              className="p-3 rounded bg-black/40 border border-white/20"
            >
              <option value="" disabled>{t("Select how it was bottled or stored")}</option>
              <option value="Bottles">{t("Bottles")}</option>
              <option value="Keg">{t("Keg")}</option>
              <option value="Cans">{t("Cans")}</option>
              <option value="Mixed packaging">{t("Mixed bottles / cans")}</option>
              <option value="Other">{t("Other")}</option>
            </select>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm font-medium">
              {t("Volume bottled, if applicable")} (<UnitSymbol kind="volume" />)
              <UnitInput
                kind="volume"
                name="bottle_volume_l"
                aria-describedby={finishVolumeError ? "finish-volume-error" : undefined}
                aria-invalid={finishVolumeError}
                min="0"
                step="0.01"
                className="p-3 rounded bg-black/40 border border-white/20"
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium">
              {t("Volume kegged, if applicable")} (<UnitSymbol kind="volume" />)
              <UnitInput
                kind="volume"
                name="keg_volume_l"
                aria-describedby={finishVolumeError ? "finish-volume-error" : undefined}
                aria-invalid={finishVolumeError}
                min="0"
                step="0.01"
                className="p-3 rounded bg-black/40 border border-white/20"
              />
            </label>
          </div>
          {finishVolumeError && (
            <p id="finish-volume-error" role="alert" className="text-sm text-amber-300">
              {t("Bottled and kegged volumes cannot exceed the total finished volume.")}
            </p>
          )}

          <label className="flex flex-col gap-2 text-sm font-medium">
            {t("Number of bottles, cans, or other containers (optional)")}
            <input
              name="package_count"
              type="number"
              min="1"
              step="1"
              className="p-3 rounded bg-black/40 border border-white/20"
            />
          </label>

          <fieldset className="flex flex-col gap-4 rounded-lg border border-white/10 p-4">
            <legend className="px-2 font-semibold">{t("Carbonation (optional)")}</legend>
            <label className="flex flex-col gap-2 text-sm font-medium">
              {t("Method")}
              <select
                name="carbonation_method"
                defaultValue=""
                className="p-3 rounded bg-black/40 border border-white/20"
              >
                <option value="">{t("Not recorded")}</option>
                <option value="Bottle conditioned">{t("Bottle conditioned")}</option>
                <option value="Force carbonated">{t("Force carbonated")}</option>
                <option value="Naturally carbonated">{t("Naturally carbonated")}</option>
                <option value="Still">{t("Still")}</option>
                <option value="Other">{t("Other")}</option>
              </select>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm font-medium">
                {t("Target carbonation (volumes of CO₂)")}
                <input
                  name="target_carbonation_volumes"
                  type="number"
                  min="0.1"
                  max="6"
                  step="0.1"
                  defaultValue={readBrewProcess(activeBatch?.brew_process).carbonation ?? ""}
                  className="p-3 rounded bg-black/40 border border-white/20"
                />
              </label>
              <label className="flex flex-col gap-2 text-sm font-medium">
                {t("Priming sugar (g)")}
                <input
                  name="priming_sugar_g"
                  type="number"
                  min="0"
                  step="0.1"
                  className="p-3 rounded bg-black/40 border border-white/20"
                />
              </label>
            </div>
          </fieldset>
          </>
          )}

          <label className="flex w-full flex-col gap-2 text-sm font-medium">
            {t("Finishing notes (optional)")}
            <PublicMentionTextarea
              name="finished_notes"
              rows={6}
              placeholder={t("Record anything notable about finishing this batch.")}
              className="min-h-32 w-full resize-y rounded border border-white/20 bg-black/40 p-3"
            />
          </label>

          <label className="flex flex-col gap-2 text-sm font-medium">
            {t("Tasting notes (optional; you can add these later)")}
            <PublicMentionTextarea
              name="tasting_notes"
              rows={6}
              className="min-h-32 w-full resize-y rounded border border-white/20 bg-black/40 p-3"
            />
          </label>

          <label className="flex items-center gap-2 text-sm opacity-80">
            <input type="checkbox" name="save_as_recipe" />
            {t("Save as recipe")}
          </label>

          <button
            disabled={lifecycleSchemaStatus !== "ready"}
            className="px-4 py-3 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {lifecycleSchemaStatus === "checking"
              ? t("Checking batch storage…")
              : t(isVegetables ? "Finish batch" : "Finish & Bottle")}
          </button>
        </form>
      </div>
    </div>
  </div>
)}

{/* Cancel batch */}
{isOwner && hasActive && (
  <>
    <form
      ref={cancelBatchFormRef}
      action={Actions.cancelBatch}
      onSubmit={(event) => {
        if (!cancelBatchConfirmedRef.current) {
          event.preventDefault();
          setConfirmCancelBatch(true);
        }
      }}
      className="mt-8 mb-4"
    >
      <input type="hidden" name="batch_id" value={activeBatch.id} />
      <input type="hidden" name="kar_id" value={kar.id} />

      <button
        type="submit"
        className="w-full rounded-lg border border-white/20 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-white/75 transition-colors hover:border-white/30 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
      >
        {t("Cancel batch")}
      </button>
    </form>
    <ConfirmDialog
      open={confirmCancelBatch}
      title={t("Cancel this batch?")}
      message={t("This will cancel the active batch and free the vessel. This action cannot be undone.")}
      confirmLabel={t("Cancel batch")}
      onConfirm={() => {
        if (!cancelBatchFormRef.current) return false;
        cancelBatchConfirmedRef.current = true;
        cancelBatchFormRef.current?.requestSubmit();
        cancelBatchConfirmedRef.current = false;
        return true;
      }}
      onCancel={() => setConfirmCancelBatch(false)}
    />

    <div className="w-full h-px bg-white/10 my-6"></div>
  </>
)}

{hasActive && isOwner && !isVegetables && splitVessels.length >= 2 && (
  <SplitBatchPanel
    key={`split-${activeBatch.id}`}
    batch={{ ...activeBatch, volume_l: currentVolume(activeBatch) }}
    vessels={splitVessels}
  />
)}

{hasActive && isOwner && (
  <BatchReminders
    key={`reminders-${activeBatch.id}`}
    batchId={activeBatch.id}
    stage={
      isVegetables
        ? "vegetables"
        : activeBatch.status === "Conditioning"
        ? "conditioning"
        : ["Sekundær", "secondary"].includes(activeBatch.status)
          ? "secondary"
          : "primary"
    }
  />
)}

{hasActive && (
  <>
    {(isContributor || hasSharedContributors) && (
      <BatchActivity key={`batch-activity-${activeBatch.id}`} batchId={activeBatch.id} />
    )}
    {(isContributor || hasSharedContributors) && (
      <section className="mb-6 rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-green-300">
            {t("Vessel activity")}
          </h2>
          <ExpandArrowButton
            expanded={openSharedNotes}
            label={t("Vessel activity")}
            controls="vessel-activity-content"
            onClick={() => setOpenSharedNotes((open) => !open)}
          />
        </div>
        {openSharedNotes && (
          <div id="vessel-activity-content" className="mt-4">
            <VesselActivity karId={kar.id} />
          </div>
        )}
      </section>
    )}
    <section className="mb-6 rounded-xl border border-white/10 bg-white/5 p-4">
      <h2 className="text-lg font-semibold text-green-300">
        {t("Batch notes & pictures")}
      </h2>
      <div id="batch-notes-content" className="mt-4">
        {notesError && (
          <p role="alert" className="mb-3 text-sm text-red-300">
            {notesError}
          </p>
        )}
        <KarNotesClient
          batchId={activeBatch.id}
          karId={kar.id}
          userId={user.id}
          notes={notes}
          onNoteAdded={refreshBatchNotes}
        />
      </div>
    </section>
  </>
)}

{canContribute && (activeBatch ?? historyBatch) && (
  <div className="mb-6">
    <BatchLabelDesign batchId={String((activeBatch ?? historyBatch).id)} />
  </div>
)}

{/* An empty vessel has nothing to share, but friends who are still on it can be removed. */}
{isOwner && (
  <VesselSettings
    vesselId={String(kar.id)}
    canShare={hasActive || hasSharedContributors}
    isPublic={kar.is_public}
    visibilityError={visibilityError}
    onToggleVisibility={toggleVisibility}
    onShowQr={() => void showVesselQr()}
    onSharingChange={setHasSharedContributors}
  />
)}
  </div>
    </main>
  );
}