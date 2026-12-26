"use client";

import { readVegetableProcess, VEGETABLES } from "@/lib/recipes/vegetables";
import VegetableDetails from "@/app/components/VegetableDetails";
import PageLoading from "@/app/components/PageLoading";
import { Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { inParts, loadAllRows } from "@/lib/supabase/loadAllRows";
import MenuOverlay from "./MenuOverlay";
import BackButton from "./BackButton";
import PageHeading from "../components/PageHeading";
import PageGuide from "@/app/components/PageGuide";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import BatchOutcomeSharing from "@/app/components/BatchOutcomeSharing";
import BatchTastings from "@/app/components/BatchTastings";
import NoteBacklinks from "@/app/components/NoteBacklinks";
import SGReadingsList from "@/app/components/SGReadingsList";
import { Qty, UnitAwareText } from "@/app/components/Units";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import PrintLink from "@/app/components/PrintLink";
import ReplayLink from "@/app/components/ReplayLink";
import TimelapsePlayer, { PlayIcon } from "@/app/components/TimelapsePlayer";
import { rackingLoss } from "@/lib/brewing/batchVolume";
import { formatSecondaryAdditions } from "@/lib/recipes/secondaryAdditions";
import { isFinishedBatch } from "@/lib/recipes/fromBatch";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { useAuthContext } from "@/app/providers/AuthProvider";

function ChartLoading() {
  const { t } = useTranslation();
  return <p className="text-sm text-white/60">{t("Loading chart…")}</p>;
}

const BatchSGChart = dynamic(
  () => import("../components/BatchSGChart"),
  { ssr: false, loading: () => <ChartLoading /> }
);

async function fetchReadings(batchId?: string): Promise<{ readings: any[]; canViewGraph: boolean }> {
  const response = await fetch(
    batchId ? `/api/sg?batchId=${encodeURIComponent(batchId)}` : "/api/sg",
    { credentials: "include", cache: "no-store" }
  );
  const result: { readings?: any[]; canViewGraph?: boolean; error?: string } = await response.json();
  if (!response.ok) throw new Error(result.error || `Could not load SG readings (${response.status})`);
  return { readings: result.readings ?? [], canViewGraph: result.canViewGraph === true };
}

function hasTypeSpecificRecipe(batch: any) {
  return Boolean(
    batch.honey_type ||
      batch.fruits?.length ||
      batch.malts?.length ||
      batch.hops?.length ||
      batch.boil_time ||
      batch.juice_type ||
      batch.sugar_amount ||
      batch.ingredients?.length ||
      batch.steps?.length
  );
}

function getCurrentAbv(og: unknown, readings: Array<{ sg: unknown }>) {
  if (og === null || og === undefined || og === "" || readings.length === 0) {
    return null;
  }

  const originalGravity = Number(og);
  const currentGravity = Number(readings[readings.length - 1].sg);
  if (!Number.isFinite(originalGravity) || !Number.isFinite(currentGravity)) {
    return null;
  }

  return ((originalGravity - currentGravity) * 131.25).toFixed(2);
}

function getHistoryStatus(batch: any) {
  const status = String(batch.status ?? "").toLowerCase();
  if (isFinishedBatch(batch)) {
    return "finished";
  }
  if (status === "split") return "split";
  if (["aktiv", "active", "sekundær", "secondary", "conditioning"].includes(status)) {
    return "active";
  }
  return "other";
}

function getFinishedAbv(batch: any) {
  const abv =
    batch.abv === null || batch.abv === undefined || batch.abv === ""
      ? null
      : Number(batch.abv);
  if (abv !== null && Number.isFinite(abv)) {
    return abv;
  }
  if (
    batch.og === null ||
    batch.og === undefined ||
    batch.fg === null ||
    batch.fg === undefined
  ) {
    return null;
  }
  const og = Number(batch.og);
  const fg = Number(batch.fg);
  return Number.isFinite(og) && Number.isFinite(fg) && og >= fg
    ? (og - fg) * 131.25
    : null;
}

function BatchHistoryContent() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedBatchId = searchParams.get("batchId");
  // A tasting reminder goes straight to the form for a new note.
  const requestedTasting = searchParams.get("tasting") === "1";

  const { user } = useAuthContext();
  const userId = user?.id;
  const [remembered] = useState(() =>
    recallPage<{ batches: any[]; kars: any[]; savedRecipes: Record<string, string>; canViewSGGraph: boolean }>(
      userId,
      "batch-history"
    )
  );
  const [loading, setLoading] = useState(!remembered);
  const [batches, setBatches] = useState<any[]>(remembered?.batches ?? []);
  const [kars, setKars] = useState<any[]>(remembered?.kars ?? []);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Stays filled after closing, so the details are there while the batch folds together.
  const [openedBefore, setOpenedBefore] = useState<Set<string>>(new Set());
  const opened = expanded ? new Set(openedBefore).add(expanded) : openedBefore;
  const [batchTypeFilter, setBatchTypeFilter] = useState("All");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchStatusFilter, setBatchStatusFilter] = useState("All");
  const [batchRecipeFilter, setBatchRecipeFilter] = useState("All");
  const [batchSort, setBatchSort] = useState<
    "newest" | "oldest" | "name" | "finished" | "abv"
  >("newest");
  const [sgReadingsError, setSgReadingsError] = useState("");
  const loadedReadings = useRef(new Set<string>());
  const [canViewSGGraph, setCanViewSGGraph] = useState(remembered?.canViewSGGraph ?? false);
  const [batchLoadError, setBatchLoadError] = useState("");
  const [savedRecipes, setSavedRecipes] = useState<Record<string, string>>(remembered?.savedRecipes ?? {});
  const [recipeLookupError, setRecipeLookupError] = useState(false);
  const [savingRecipeId, setSavingRecipeId] = useState<string | null>(null);
  const [recipeErrors, setRecipeErrors] = useState<Record<string, string>>({});
  const [recipeWarnings, setRecipeWarnings] = useState<Record<string, string>>({});

  // ⭐ NEW: delete confirmation modal state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [timelapseBatchIds, setTimelapseBatchIds] = useState<Set<string>>(new Set());
  const [timelapseBatch, setTimelapseBatch] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    async function load() {
      const {
        data: { session },
      } = await supabaseBrowser.auth.getSession();

      if (!session) {
        router.replace("/auth/login");
        return;
      }

      const userId = session.user.id;

      // Everything that doesn't depend on the batches is loaded at the same time as them.
      const [batchesRaw, karsResult, savedRecipesRaw, readingsResult] = await Promise.all([
        loadAllRows((from, to) =>
          supabaseBrowser
            .from("batches")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to)
        ).catch((error) => {
          console.error("Could not load batch history", error);
          return null;
        }),
        supabaseBrowser.from("kar").select("*").eq("user_id", userId),
        loadAllRows((from, to) =>
          supabaseBrowser
            .from("recipes")
            .select("id, batch_id")
            .eq("user_id", userId)
            .not("batch_id", "is", null)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to)
        ).catch((error) => {
          console.error("Could not check recipes saved from batches", error);
          return null;
        }),
        fetchReadings().catch((error) => {
          console.error("Could not load SG readings for batch timelines", error);
          return null;
        }),
      ]);

      if (!batchesRaw) {
        setBatchLoadError(t("Batch history could not be loaded."));
        setLoading(false);
        return;
      }

      const sortedKars = [...(karsResult.data ?? [])].sort(
        (a, b) => a.nummer - b.nummer
      );

      if (savedRecipesRaw) {
        const byBatch: Record<string, string> = {};
        for (const recipe of savedRecipesRaw) {
          if (recipe.batch_id && !byBatch[recipe.batch_id]) {
            byBatch[recipe.batch_id] = recipe.id;
          }
        }
        setSavedRecipes(byBatch);
      }
      setRecipeLookupError(!savedRecipesRaw);

      const notesRaw = (
        await Promise.all(
          inParts(batchesRaw.map((batch) => batch.id)).map((batchIds) =>
            loadAllRows((from, to) =>
              supabaseBrowser
                .from("batch_notes")
                .select("*")
                .in("batch_id", batchIds)
                .order("created_at", { ascending: false })
                .order("id")
                .range(from, to)
            )
          )
        ).catch((error) => {
          console.error("Could not load batch notes", error);
          return [];
        })
      ).flat();

      if (readingsResult) {
        setCanViewSGGraph(readingsResult.canViewGraph);
      } else {
        setSgReadingsError(t("SG readings could not be loaded."));
      }
      // Only the newest reading of each active batch. The rest is loaded when a batch is opened.
      const newestReadings = new Map(
        (readingsResult?.readings ?? []).map((reading) => [reading.batch_id, reading])
      );

      const enriched = batchesRaw.map((batch) => {
        const index = sortedKars.findIndex((k) => k.id === batch.aktivt_kar);
        const previousKar = sortedKars.find((k) => k.id === batch.aktivt_kar);
        const previousKarNumber = previousKar
          ? sortedKars.findIndex((k) => k.id === previousKar.id) + 1
          : null;

        const batchNotes = notesRaw.filter(
          (n) => n.batch_id === batch.id
        );

        return {
          ...batch,
          vesselNumber: index !== -1 ? index + 1 : null,
          previousVesselNumber: previousKarNumber,
          notesLog: batchNotes,
          sgReadings: newestReadings.has(batch.id) ? [newestReadings.get(batch.id)] : [],
          sgLoaded: false,
        };
      });

      // A batch can already have been opened, and then has all its readings.
      setBatches((current) => {
        const opened = new Map(
          current.filter((batch) => loadedReadings.current.has(batch.id)).map((batch) => [batch.id, batch.sgReadings])
        );
        return enriched.map((batch) =>
          opened.has(batch.id) ? { ...batch, sgReadings: opened.get(batch.id), sgLoaded: true } : batch
        );
      });
      setKars(sortedKars);
      setLoading(false);
    }

    load();
  }, [router, t]);

  useEffect(() => {
    if (loading || batchLoadError) return;
    rememberPage(userId, "batch-history", { batches, kars, savedRecipes, canViewSGGraph });
  }, [loading, batchLoadError, userId, batches, kars, savedRecipes, canViewSGGraph]);

  useEffect(() => {
    if (!expanded || loading || loadedReadings.current.has(expanded)) return;
    let active = true;
    fetchReadings(expanded)
      .then(({ readings, canViewGraph }) => {
        if (!active) return;
        loadedReadings.current.add(expanded);
        setSgReadingsError("");
        setCanViewSGGraph(canViewGraph);
        setBatches((current) =>
          current.map((batch) =>
            batch.id === expanded ? { ...batch, sgReadings: readings, sgLoaded: true } : batch
          )
        );
      })
      .catch((error) => {
        console.error("Could not load SG readings for a batch", error);
        if (active) setSgReadingsError(t("SG readings could not be loaded."));
      });
    return () => { active = false; };
  }, [expanded, loading, t]);

  useEffect(() => {
    let active = true;
    fetch("/api/brewcam/timelapses", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (active) setTimelapseBatchIds(new Set(body.batchIds));
      })
      .catch((error) => console.error("Could not check for timelapses", error));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!requestedBatchId || batches.length === 0) return;
    const requestedBatch = batches.find(
      (batch) => String(batch.id) === requestedBatchId
    );
    if (requestedBatch) setExpanded(String(requestedBatch.id));
  }, [batches, requestedBatchId]);

  useEffect(() => {
    if (!requestedBatchId || expanded !== requestedBatchId) return;
    // The tasting notes are far down in the batch, which has to finish unfolding first.
    const timeout = window.setTimeout(() => {
      document
        .getElementById(`${requestedTasting ? "batch-tastings" : "batch-record"}-${requestedBatchId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, requestedTasting ? 400 : 0);
    return () => window.clearTimeout(timeout);
  }, [expanded, requestedBatchId, requestedTasting]);

  function toggle(id: string) {
    setOpenedBefore(opened);
    setExpanded(expanded === id ? null : id);
  }

  const filteredBatches = batches
    .filter(
      (batch) =>
        batchTypeFilter === "All" ||
        String(batch.type ?? "").toLowerCase() === batchTypeFilter.toLowerCase()
    )
    .filter(
      (batch) =>
        batchStatusFilter === "All" ||
        getHistoryStatus(batch) === batchStatusFilter
    )
    .filter(
      (batch) =>
        batchRecipeFilter === "All" ||
        (batchRecipeFilter === "linked"
          ? Boolean(batch.recipe_id)
          : !batch.recipe_id)
    )
    .filter((batch) => {
      const query = batchSearch.trim().toLowerCase();
      return (
        !query ||
        String(batch.name ?? "").toLowerCase().includes(query) ||
        String(batch.type ?? "").toLowerCase().includes(query) ||
        String(batch.recipe_snapshot?.name ?? "").toLowerCase().includes(query)
      );
    });

  const sortedBatches = [...filteredBatches].sort((a, b) => {
    if (batchSort === "name") {
      return String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, {
        sensitivity: "base",
      });
    }
    if (batchSort === "abv") {
      const aAbv = getFinishedAbv(a);
      const bAbv = getFinishedAbv(b);
      if (aAbv === null) return bAbv === null ? 0 : 1;
      if (bAbv === null) return -1;
      return bAbv - aAbv;
    }
    const aDate =
      batchSort === "finished" ? a.finished_date ?? a.startdato : a.startdato;
    const bDate =
      batchSort === "finished" ? b.finished_date ?? b.startdato : b.startdato;
    if (batchSort === "finished") {
      const aIsFinished = getHistoryStatus(a) === "finished";
      const bIsFinished = getHistoryStatus(b) === "finished";
      if (aIsFinished !== bIsFinished) return aIsFinished ? -1 : 1;
    }
    const aTimestamp = aDate ? new Date(aDate).getTime() : null;
    const bTimestamp = bDate ? new Date(bDate).getTime() : null;
    if (aTimestamp === null || !Number.isFinite(aTimestamp)) {
      return bTimestamp === null || !Number.isFinite(bTimestamp) ? 0 : 1;
    }
    if (bTimestamp === null || !Number.isFinite(bTimestamp)) return -1;
    const direction = batchSort === "oldest" ? 1 : -1;
    return direction * (aTimestamp - bTimestamp);
  });

  async function deleteBatch(id: string) {
    const res = await fetch("/api/batches/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });

    if (res.ok) {
      setBatches((prev) => prev.filter((b) => b.id !== id));
    }
  }

  async function saveBatchAsRecipe(id: string) {
    setSavingRecipeId(id);
    setRecipeErrors((current) => ({ ...current, [id]: "" }));
    setRecipeWarnings((current) => ({ ...current, [id]: "" }));
    try {
      const response = await fetch(`/api/batches/${encodeURIComponent(id)}/save-recipe`, {
        method: "POST",
      });
      const result: {
        recipeId?: string;
        linked?: boolean;
        error?: string;
        warning?: string;
        recipeLimit?: number;
      } =
        await response.json();
      const transferWarning = result.warning;
      if (transferWarning) {
        setRecipeWarnings((current) => ({ ...current, [id]: t(transferWarning) }));
      }
      if (result.recipeId) {
        const recipeId = result.recipeId;
        setSavedRecipes((current) => ({ ...current, [id]: recipeId }));
        if (result.linked) {
          setBatches((current) => current.map((batch) =>
            batch.id === id ? { ...batch, recipe_id: recipeId } : batch
          ));
        }
      }
      if (!response.ok) {
        const knownErrors = [
          "Authentication required",
          "Invalid batch ID",
          "Batch not found",
          "Could not load this batch.",
          "Only finished batches can be saved as recipes.",
          "Could not check for a saved recipe.",
          "Could not verify your recipe limit. Please try again.",
          "Could not load batch notes.",
          "Could not save this batch as a recipe.",
          "Recipe saved, but it could not be linked to the batch.",
        ];
        const error = result.error === "recipe_limit"
          ? t("Free accounts can save up to {count} recipes. Delete a recipe or upgrade to Premium to save more.")
              .replace("{count}", String(result.recipeLimit))
          : t(result.error && knownErrors.includes(result.error)
              ? result.error
              : "Could not save this batch as a recipe.");
        setRecipeErrors((current) => ({ ...current, [id]: error }));
      } else if (!result.recipeId) {
        setRecipeErrors((current) => ({ ...current, [id]: t("Could not save this batch as a recipe.") }));
      }
    } catch (error) {
      console.error("Could not save batch as recipe", error);
      setRecipeErrors((current) => ({ ...current, [id]: t("Could not save this batch as a recipe.") }));
    } finally {
      setSavingRecipeId(null);
    }
  }

  if (loading) {
  return (
    <PageLoading as="main" className="min-h-screen flex items-center justify-center text-white">
      <div className="bg-black/60 backdrop-blur-md px-6 py-4 rounded-xl border border-white/10">
        {t("Loading batches…")}
      </div>
    </PageLoading>
  );
}

  return (
    <main className="min-h-screen px-6 py-12 text-white flex justify-center">
      <div className="bg-black/60 backdrop-blur-md p-8 rounded-xl w-full max-w-4xl border border-white/10 relative pt-16 sm:pt-16">

        <div className="absolute top-2 sm:top-4 right-4 z-40">
          <MenuOverlay />
        </div>

        <div className="absolute top-2 sm:top-4 left-4 z-40">
          <BackButton />
        </div>

        <PageHeading
          title={t("Batch history")}
          subtitle={t("Review your batches, fermentation details, and SG readings.")}
        />
        <PageGuide
          buttonLabel={t("Batch history guide")}
          eyebrow={t("Learn from every batch")}
          title={t("Find the details behind each brew.")}
          description={t("Batch history keeps your finished and active batches together, with readings, notes, and results recorded along the way.")}
          sectionHeading={t("Finding your way around")}
          sections={[
            {
              title: t("Search and narrow the list"),
              description: t("Search by batch details, or filter by batch type, stage, and whether it is linked to a recipe. The count shows how many batches match."),
            },
            {
              title: t("Change the sort order"),
              description: t("Use the sort menu to find recent batches, browse by name, or compare finished batches by ABV."),
            },
            {
              title: t("Open a batch record"),
              description: t("Each card brings together its fermentation status, gravity readings, notes, recipe, and finishing details when available."),
            },
            {
              title: t("Add tasting notes"),
              description: t("Open a finished batch to write a dated tasting note, and add new ones as it matures. You can edit or delete them later."),
            },
          ]}
          illustration="history"
          footer={t("Clear the filters to return to your full brewing history.")}
        />
        {batchLoadError && (
          <p role="alert" className="mb-6 text-center text-sm text-red-300">
            {batchLoadError}
          </p>
        )}

        {sgReadingsError && (
          <p role="alert" className="mb-6 text-center text-sm text-amber-300">
            {sgReadingsError}
          </p>
        )}

        {!batchLoadError && batches.length > 0 && (
          <section aria-label={t("Filter batches")} className="mx-auto mb-6 max-w-full space-y-3 sm:w-fit">
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="min-w-0 flex-1">
                <span className="sr-only">{t("Search batches")}</span>
                <input
                  type="search"
                  value={batchSearch}
                  onChange={(event) => setBatchSearch(event.target.value)}
                  placeholder={t("Search batches")}
                  className="w-full rounded-lg border border-white/20 bg-black/40 p-3 text-sm"
                />
              </label>
              <label>
                <span className="sr-only">{t("Sort batches")}</span>
                <select
                  value={batchSort}
                  onChange={(event) =>
                    setBatchSort(event.target.value as typeof batchSort)
                  }
                  className="w-full rounded-lg border border-white/20 bg-black/40 p-3 text-sm sm:w-auto"
                >
                  <option value="newest">{t("Newest first")}</option>
                  <option value="oldest">{t("Oldest first")}</option>
                  <option value="name">{t("Name A–Z")}</option>
                  <option value="finished">{t("Recently finished")}</option>
                  <option value="abv">{t("Highest final ABV")}</option>
                </select>
              </label>
              <label>
                <span className="sr-only">{t("Filter by batch stage")}</span>
                <select
                  value={batchStatusFilter}
                  onChange={(event) => setBatchStatusFilter(event.target.value)}
                  className="w-full rounded-lg border border-white/20 bg-black/40 p-3 text-sm sm:w-auto"
                >
                  <option value="All">{t("All stages")}</option>
                  <option value="active">{t("Active")}</option>
                  <option value="finished">{t("Finished")}</option>
                  <option value="split">{t("Split")}</option>
                  <option value="other">{t("Other")}</option>
                </select>
              </label>
              <label>
                <span className="sr-only">{t("Filter by recipe")}</span>
                <select
                  value={batchRecipeFilter}
                  onChange={(event) => setBatchRecipeFilter(event.target.value)}
                  className="w-full rounded-lg border border-white/20 bg-black/40 p-3 text-sm sm:w-auto"
                >
                  <option value="All">{t("All recipes")}</option>
                  <option value="linked">{t("Linked to a recipe")}</option>
                  <option value="unlinked">{t("No linked recipe")}</option>
                </select>
              </label>
            </div>
            <p aria-live="polite" className="text-center text-xs text-white/50">
              {t("Showing")} {sortedBatches.length} {t("of")} {batches.length} {t("batches")}
            </p>
            <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:justify-center">
              {[
                "All",
                ...Array.from(new Set(batches.map((batch) => String(batch.type ?? "").trim()).filter(Boolean)))
                  .sort((a, b) => a.localeCompare(b)),
              ].map(
                (batchType) => (
                  <button
                    key={batchType}
                    type="button"
                    onClick={() => setBatchTypeFilter(batchType)}
                    aria-pressed={batchTypeFilter === batchType}
                    className={`rounded-lg border px-2 py-2 text-center text-sm sm:px-3 ${
                      batchTypeFilter === batchType
                        ? "border-green-500 bg-green-700"
                        : "border-white/20 bg-white/10 hover:bg-white/20"
                    }`}
                  >
                    {batchType === "All" ? t("All") : batchType}
                  </button>
                )
              )}
            </div>
          </section>
        )}

        {!batchLoadError && batches.length === 0 ? (
          <section className="rounded-xl border border-white/10 bg-white/5 p-6 text-center">
            <h2 className="font-semibold">{t("Your brewing history starts with a batch.")}</h2>
            <p className="mt-2 text-sm text-white/60">
              {t("Create a batch to track fermentation, readings, bottling, and results in one place.")}
            </p>
            <Link
              href={kars[0] ? `/kar/${encodeURIComponent(kars[0].id)}` : "/kar/new"}
              className="mt-4 inline-flex min-h-10 items-center rounded-lg border border-green-400/50 bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-600"
            >
              {kars[0] ? t("Start a batch in a vessel") : t("Create a vessel to start a batch")}
            </Link>
          </section>
        ) : !batchLoadError && sortedBatches.length === 0 ? (
          <section className="rounded-xl border border-white/10 bg-white/5 p-6 text-center">
            <p className="text-white/70">{t("No batches match these filters.")}</p>
            <button
              type="button"
              onClick={() => {
                setBatchSearch("");
                setBatchTypeFilter("All");
                setBatchStatusFilter("All");
                setBatchRecipeFilter("All");
              }}
              className="mt-4 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
            >
              {t("Clear filters")}
            </button>
          </section>
        ) : !batchLoadError ? (
          <div className="space-y-4">
            {sortedBatches.map((batch) => {
              const isSplit =
                String(batch.status ?? "").toLowerCase() === "split";
              const isFinished =
                getHistoryStatus(batch) === "finished";
              const currentAbv = isFinished || isSplit
                ? null
                : getCurrentAbv(batch.og, batch.sgReadings);
              const status = String(batch.status ?? "");
              const normalizedStatus = status.toLowerCase();
              const isSecondary = ["sekundær", "secondary"].includes(normalizedStatus);
              const statusLabel = isFinished
                ? t("Finished")
                : isSplit
                  ? t("Split")
                  : isSecondary
                  ? t("Secondary")
                  : ["aktiv", "active"].includes(normalizedStatus)
                    ? t("Primary")
                    : status;
              const isVegetables = batch.type === VEGETABLES;
              const vegetablePlan = readVegetableProcess(batch.brew_process);
              const originalGravity = Number(batch.og);
              const finalGravity =
                batch.fg === null || batch.fg === undefined
                  ? null
                  : Number(batch.fg);
              const currentGravity =
                !isFinished && !isSplit && batch.sgReadings.length > 0
                  ? Number(batch.sgReadings[batch.sgReadings.length - 1].sg)
                  : null;
              const abvValue = isFinished
                ? batch.abv === null || batch.abv === undefined
                  ? null
                  : Number(batch.abv)
                : currentAbv === null
                  ? null
                  : Number(currentAbv);
              const packagedYield =
                isFinished &&
                Number(batch.volume_l) > 0 &&
                Number(batch.packaged_volume_l) >= 0
                  ? (Number(batch.packaged_volume_l) / Number(batch.volume_l)) * 100
                  : null;
              const batchMetrics = isVegetables ? [
                { label: t("Salt"), value: vegetablePlan.salt_percent === null ? "—" : `${vegetablePlan.salt_percent}%` },
                { label: t("Days"), value: String(vegetablePlan.days ?? "—") },
                { label: t("Target pH"), value: String(vegetablePlan.target_ph ?? "—") },
              ] : [
                {
                  label: "OG",
                  value: Number.isFinite(originalGravity)
                    ? originalGravity.toFixed(3)
                    : "—",
                },
                ...(isSplit
                  ? [{
                      label: t("Split on"),
                      value: batch.split_at
                        ? new Date(batch.split_at).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")
                        : "—",
                    }]
                  : [{
                      label: isFinished ? "FG" : t("Current SG"),
                      value: Number.isFinite(isFinished ? finalGravity : currentGravity)
                        ? Number(isFinished ? finalGravity : currentGravity).toFixed(3)
                        : "—",
                    },
                    ...(isFinished || canViewSGGraph
                      ? [{
                          label: isFinished ? t("Final ABV") : t("Current ABV"),
                          value: abvValue !== null && Number.isFinite(abvValue)
                            ? `${abvValue.toFixed(1)}%`
                            : "—",
                        }]
                      : [])]),
              ];
              const splitChildren = isSplit
                ? batches.filter(
                    (child) => child.split_parent_batch_id === batch.id
                  )
                : [];
              const recipeSnapshot =
                batch.recipe_snapshot &&
                typeof batch.recipe_snapshot === "object" &&
                !Array.isArray(batch.recipe_snapshot)
                  ? (batch.recipe_snapshot as Record<string, unknown>)
                  : null;

              return (
                <div
                  key={batch.id}
                  id={`batch-record-${batch.id}`}
                className="rounded-2xl border border-white/15 bg-gradient-to-br from-white/[0.09] via-white/[0.05] to-black/40 p-4 shadow-lg shadow-black/15 sm:p-5"
                >
                <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 sm:flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-bold text-green-200 sm:text-xl">
                        {batch.name || t("Unnamed batch")}
                      </h2>
                      <span
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          isFinished
                            ? "border-green-300/20 bg-green-300/10 text-green-100"
                            : isSplit
                              ? "border-sky-300/20 bg-sky-300/10 text-sky-100"
                            : isSecondary
                              ? "border-amber-200/20 bg-amber-200/10 text-amber-100"
                              : "border-white/15 bg-white/5 text-white/75"
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-white/55 sm:text-sm">
                      {batch.type || t("Batch")}
                      {batch.batchnummer ? ` · ${t("Batch")} ${batch.batchnummer}` : ""}
                      {batch.startdato
                        ? ` · ${t("Started")} ${new Date(batch.startdato).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}`
                        : ""}
                      {isFinished && batch.finished_date
                        ? ` · ${t("Finished")} ${new Date(batch.finished_date).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}`
                        : ""}
                    </p>
                    {batch.recipe_id ? (
                        <p className="mt-2 text-sm">
                          <span className="text-white/55">{t("Recipe")}: </span>
                          <Link
                            href={`/my-recipes/${encodeURIComponent(batch.recipe_id)}`}
                            className="font-semibold text-green-200 underline underline-offset-2"
                          >
                            {String(recipeSnapshot?.name ?? t("View source recipe"))}
                          </Link>
                        </p>
                    ) : recipeSnapshot?.name ? (
                        <p className="mt-2 text-sm text-white/65">
                          {t("Recipe at brew time")}: {String(recipeSnapshot.name)}
                        </p>
                    ) : null}
                    {isFinished && !isVegetables && batch.packaged_volume_l != null && (
                        <p className="mt-2 text-sm text-green-100/80">
                          <strong>{t("Outcome")}:</strong>{" "}
                          <Qty kind="volume" value={batch.packaged_volume_l} /> {t("packaged")}
                          {packagedYield !== null
                            ? ` · ${packagedYield.toFixed(1)}% ${t("of planned volume")}`
                            : ""}
                          {abvValue !== null && Number.isFinite(abvValue)
                            ? ` · ${abvValue.toFixed(1)}% ABV`
                            : ""}
                        </p>
                    )}
                    {batch.split_parent_batch_id && (
                      <p className="mt-2 text-sm text-white/65">
                        {t("Split from")}{" "}
                        <Link
                          href={`/batch-history?batchId=${encodeURIComponent(batch.split_parent_batch_id)}`}
                          className="font-semibold text-green-200 underline underline-offset-2"
                        >
                          {t("batch")}{" "}
                          {batches.find(
                            (parent) => parent.id === batch.split_parent_batch_id
                          )?.batchnummer ?? t("source")}
                        </Link>
                      </p>
                    )}
                    {isSplit && splitChildren.length > 0 && (
                      <div className="mt-2 space-y-1 text-sm text-white/65">
                        <p>
                          {t("Split into")}{" "}
                          {splitChildren.map((child, index) => (
                            <span key={child.id}>
                              {index > 0 ? ", " : ""}
                              <Link
                                href={`/batch-history?batchId=${encodeURIComponent(child.id)}`}
                                className="font-semibold text-green-200 underline underline-offset-2"
                              >
                                {t("batch")} {child.batchnummer ?? "—"}
                              </Link>
                            </span>
                          ))}
                        </p>
                        {batch.split_loss_volume_l != null && (
                          <p>
                            {t("Transfer loss")}:{" "}
                            <Qty
                              kind="volume"
                              value={batch.split_loss_volume_l}
                            />
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    <ReplayLink batchId={batch.id} />
                    {timelapseBatchIds.has(batch.id) && (
                      <button
                        type="button"
                        onClick={() => setTimelapseBatch({ id: batch.id, name: batch.name || t("Unnamed batch") })}
                        className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs font-medium text-white/80 transition hover:border-white/20 hover:bg-white/10 hover:text-white sm:px-3 sm:text-sm"
                      >
                        <PlayIcon />
                        {t("Timelapse")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(batch.id)}
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs font-medium text-white/55 transition hover:border-white/20 hover:bg-white/10 hover:text-white/80 sm:px-3 sm:text-sm"
                    >
                      {t("Delete")}
                    </button>
                    <ExpandArrowButton
                      expanded={expanded === batch.id}
                      label={batch.name || t("batch")}
                      controls={`batch-details-${batch.id}`}
                      onClick={() => toggle(batch.id)}
                    />
                  </div>
                </div>

                {expanded !== batch.id && (
                  <div
                    aria-label={`${batch.name || t("Batch")} ${t("summary")}`}
                    className={`mt-4 grid gap-2 ${
                      batchMetrics.length === 3 ? "grid-cols-3" : "grid-cols-2"
                    }`}
                  >
                    {batchMetrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-2.5 py-2 sm:px-3"
                      >
                        <p className="truncate text-[10px] font-medium uppercase tracking-wide text-white/45 sm:text-xs">
                          {metric.label}
                        </p>
                        <p className="mt-1 truncate text-sm font-semibold text-white/90 sm:text-base">
                          {metric.value}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  id={`batch-details-${batch.id}`}
                  className={`transition-all duration-300 ease-in-out overflow-hidden ${
                    expanded === batch.id
                      ? "max-h-[6000px] mt-4 border-t border-white/10 pt-4"
                      : "max-h-0"
                  }`}
                >
                {/* Closed batches don't have their details, which would make long histories slow. */}
                {opened.has(batch.id) && (
                <div className="space-y-4 opacity-90">
                    {expanded === batch.id && (
                      <NoteBacklinks type="batch" itemId={batch.id} />
                    )}
                    {batch.recipe_id && (
                      <div className="flex flex-wrap gap-x-4 gap-y-2">
                        <Link
                          href={`/my-recipes/${encodeURIComponent(batch.recipe_id)}`}
                          className="inline-block text-sm font-semibold text-amber-200 underline underline-offset-4"
                        >
                          {t("View source recipe")}
                        </Link>
                        <Link
                          href={`/my-recipes/${encodeURIComponent(batch.recipe_id)}/versions`}
                          className="inline-block text-sm font-semibold text-amber-200 underline underline-offset-4"
                        >
                          {t("Compare recipe versions")}
                        </Link>
                        <Link
                          href={`/my-recipes?start=${encodeURIComponent(batch.recipe_id)}`}
                          className="inline-block text-sm font-semibold text-green-200 underline underline-offset-4"
                        >
                          {t("Brew this recipe again")}
                        </Link>
                      </div>
                    )}
                    <PrintLink kind="batch" id={batch.id} className="inline-block text-sm font-semibold text-green-200 underline underline-offset-4" />
                    {isFinished && (
                      <div className="space-y-3">
                        <Link
                          href={`/brew-insights/${encodeURIComponent(batch.id)}`}
                          className="inline-block text-sm font-semibold text-green-200 underline underline-offset-4"
                        >
                          {t("Review this batch’s results")}
                        </Link>
                        <div>
                          {recipeLookupError ? (
                            <p role="alert" className="text-sm text-red-300">{t("Could not check recipes saved from batches.")}</p>
                          ) : savedRecipes[batch.id] ? (
                            <Link
                              href={`/my-recipes/${encodeURIComponent(savedRecipes[batch.id])}`}
                              className="text-sm font-semibold text-green-200 underline underline-offset-4"
                            >
                              {t("View recipe saved from this batch")}
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled={savingRecipeId !== null}
                              onClick={() => saveBatchAsRecipe(batch.id)}
                              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-500 disabled:opacity-50"
                            >
                              {savingRecipeId === batch.id ? t("Saving…") : t("Save as recipe")}
                            </button>
                          )}
                          {recipeErrors[batch.id] && (
                            <p role="alert" className="mt-2 text-sm text-red-300">{recipeErrors[batch.id]}</p>
                          )}
                          {recipeWarnings[batch.id] && (
                            <p role="status" className="mt-2 text-sm text-amber-200">{recipeWarnings[batch.id]}</p>
                          )}
                        </div>
                      </div>
                    )}
                    {recipeSnapshot && (
                      <section className="space-y-2 rounded-lg border border-white/10 bg-black/20 p-4">
                        <h3 className="font-semibold text-green-300">
                          {t("Recipe targets when this batch started")}
                        </h3>
                        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/75">
                          {recipeSnapshot.og != null &&
                            Number.isFinite(Number(recipeSnapshot.og)) && (
                              <span>
                                OG {Number(recipeSnapshot.og).toFixed(3)}
                                {Number.isFinite(Number(batch.og))
                                  ? ` · ${t("actual")} ${Number(batch.og).toFixed(3)}`
                                  : ""}
                              </span>
                            )}
                          {recipeSnapshot.fg != null &&
                            Number.isFinite(Number(recipeSnapshot.fg)) && (
                              <span>
                                {t("FG target")} {Number(recipeSnapshot.fg).toFixed(3)}
                                {batch.fg != null
                                  ? ` · ${t("actual")} ${Number(batch.fg).toFixed(3)}`
                                  : ""}
                              </span>
                            )}
                          {recipeSnapshot.abv != null &&
                            Number.isFinite(Number(recipeSnapshot.abv)) && (
                              <span>
                                {t("ABV target")} {Number(recipeSnapshot.abv).toFixed(1)}%
                                {batch.abv != null
                                  ? ` · ${t("actual")} ${Number(batch.abv).toFixed(1)}%`
                                  : ""}
                              </span>
                            )}
                          {recipeSnapshot.volume != null && (
                            <span>
                              {t("Volume target")}{" "}
                              <Qty kind="volume" value={String(recipeSnapshot.volume)} />
                            </span>
                          )}
                        </div>
                      </section>
                    )}
                    {batch.type === "Beer" && batch.beer_style && (
                      <p className="text-sm">
                        <strong>{t("Beer style")}:</strong> {batch.beer_style}
                      </p>
                    )}

                    <p className="text-sm">
                      <strong>{isSplit ? t("Volume before split:") : t("Planned volume:")}</strong>{" "}
                      <Qty
                        kind="volume"
                        value={
                          isSplit
                            ? batch.split_original_volume_l ?? batch.volume_l
                            : batch.volume_l
                        }
                      />
                    </p>
                    {rackingLoss(batch) > 0 && (
                      <p className="text-sm">
                        <strong>{t("Lost when racking:")}</strong>{" "}
                        <Qty kind="volume" value={rackingLoss(batch)} />
                      </p>
                    )}
                    {isSplit && Number(batch.split_transfer_loss_l) > 0 && (
                      <p className="text-sm">
                        <strong>{t("Transfer loss:")}</strong>{" "}
                        <Qty kind="volume" value={batch.split_transfer_loss_l} />
                      </p>
                    )}

                    {!isVegetables && (
                      <p className="text-sm">
                        <strong>OG:</strong> {Number(batch.og).toFixed(3)}
                      </p>
                    )}

                    {batch.fg && (
                      <p className="text-sm">
                        <strong>FG:</strong> {Number(batch.fg).toFixed(3)}
                      </p>
                    )}

                    {batch.abv !== null && batch.abv !== undefined && (
                      <p className="text-sm">
                        <strong>{t("Final ABV")}:</strong> {Number(batch.abv).toFixed(2)}%
                      </p>
                    )}

                    <p className="text-sm">
                      <strong>{t("Start date")}:</strong>{" "}
                      {new Date(batch.startdato).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}
                    </p>

                    {!isVegetables && <section className="mt-6" aria-label={t("SG development chart")}>
                      <h3 className="text-xl font-bold mb-3 text-green-300">
                        {t("SG development")}
                      </h3>
                      {!batch.sgLoaded ? (
                       <p className="text-sm text-zinc-400">
                         {sgReadingsError || t("Loading…")}
                       </p>
                      ) : batch.sgReadings.length === 0 ? (
                       <p className="text-sm text-zinc-400">
                         {t("No SG readings recorded.")}
                       </p>
                      ) : canViewSGGraph ? (
                       <div className="bg-black/40 p-4 rounded-lg border border-white/10">
                         <BatchSGChart
                           batchId={String(batch.id)}
                           readings={batch.sgReadings}
                           onDeleted={(readingId) =>
                             setBatches((current) =>
                               current.map((item) =>
                                 item.id === batch.id
                                   ? {
                                       ...item,
                                       sgReadings: item.sgReadings.filter(
                                         (reading: { id: string }) =>
                                           reading.id !== readingId
                                       ),
                                     }
                                   : item
                               )
                             )
                           }
                         />
                       </div>
                      ) : (
                       <p className="text-sm text-white/70">
                         {t("Your SG readings are saved. The development graph is part of Premium.")}{" "}
                         <a href="/premium" className="text-green-200 underline">{t("Explore Premium")}</a>
                        </p>
                      )}
                      {canViewSGGraph && currentAbv !== null && (
                        <p className="mt-4 text-center text-lg font-semibold text-green-300">
                          {t("Current ABV")}: {currentAbv}%
                        </p>
                      )}
                      {batch.sgLoaded && !canViewSGGraph && batch.sgReadings.length > 0 && (
                        <section
                          aria-label={t("Saved specific gravity readings")}
                          className="mt-4 rounded-lg border border-white/10 bg-black/30 p-4"
                        >
                          <h3 className="mb-3 font-semibold text-green-300">
                            {t("Recorded readings")}
                          </h3>
                          <SGReadingsList
                            batchId={String(batch.id)}
                            readings={batch.sgReadings}
                            onDeleted={(readingId) =>
                              setBatches((current) =>
                                current.map((item) =>
                                  item.id === batch.id
                                    ? {
                                        ...item,
                                        sgReadings: item.sgReadings.filter(
                                          (reading: { id: string }) =>
                                            reading.id !== readingId
                                        ),
                                      }
                                    : item
                                )
                              )
                            }
                          />
                        </section>
                      )}
                    </section>}

                    {(batch.type === "Beer" || batch.type === "Braggot") && (
                      <>
                        {batch.ibu !== null && batch.ibu !== undefined && (
                          <p className="text-sm">
                            <strong>IBU:</strong> {Number(batch.ibu).toFixed(0)}
                          </p>
                        )}
                        {batch.ebc !== null && batch.ebc !== undefined && (
                          <p className="text-sm">
                            <strong>EBC:</strong> {Number(batch.ebc).toFixed(0)}
                          </p>
                        )}
                      </>
                    )}

                    {batch.finished_date && (
                      <p className="text-sm">
                        <strong>{t("Finished")}:</strong>{" "}
                        {new Date(batch.finished_date).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}
                      </p>
                    )}

                    {batch.finished_notes && (
                      <p className="text-sm whitespace-pre-line">
                        <strong>{t("Finished notes")}:</strong>{"\n"}
                        <UnitAwareText text={batch.finished_notes} />
                      </p>
                    )}

                    {batch.packaged_volume_l != null && (
                      <section className="space-y-2 rounded-lg border border-white/10 bg-black/20 p-4">
                        <h3 className="font-semibold text-green-300">{t("Bottling & storage")}</h3>
                        <p className="text-sm">
                          <strong>{t("Total finished volume")}:</strong>{" "}
                          <Qty kind="volume" value={batch.packaged_volume_l} />
                        </p>
                        {batch.packaging_method && (
                          <p className="text-sm">
                            <strong>{t("Method")}:</strong>{" "}
                            {batch.packaging_method === "Mixed packaging"
                              ? t("Mixed bottles / cans")
                              : batch.packaging_method}
                          </p>
                        )}
                        {batch.package_count != null && (
                          <p className="text-sm">
                            <strong>{t("Containers")}:</strong> {batch.package_count}
                          </p>
                        )}
                        {batch.bottle_volume_l != null && (
                          <p className="text-sm">
                            <strong>{t("Bottled")}:</strong>{" "}
                            <Qty kind="volume" value={batch.bottle_volume_l} />
                          </p>
                        )}
                        {batch.keg_volume_l != null && (
                          <p className="text-sm">
                            <strong>{t("Kegged")}:</strong>{" "}
                            <Qty kind="volume" value={batch.keg_volume_l} />
                          </p>
                        )}
                        {batch.carbonation_method && (
                          <p className="text-sm">
                            <strong>{t("Carbonation")}:</strong> {batch.carbonation_method}
                            {batch.target_carbonation_volumes != null
                              ? ` · ${Number(batch.target_carbonation_volumes).toFixed(1)} volumes CO₂`
                              : ""}
                          </p>
                        )}
                        {batch.priming_sugar_g != null && (
                          <p className="text-sm">
                            <strong>{t("Priming sugar")}:</strong>{" "}
                            {Number(batch.priming_sugar_g).toFixed(1)} g
                          </p>
                        )}
                      </section>
                    )}

                    {isFinished && (
                      <div id={`batch-tastings-${batch.id}`} className="scroll-mt-24 rounded-lg border border-white/10 bg-black/20 p-4">
                        <BatchTastings
                          batchId={String(batch.id)}
                          startOpen={requestedTasting && String(batch.id) === requestedBatchId}
                        />
                      </div>
                    )}

                    {isFinished && (
                      <BatchOutcomeSharing
                        batchId={batch.id}
                        batchType={batch.type}
                        hasSourceRecipe={Boolean(batch.recipe_id)}
                        initiallyShared={batch.share_outcome_publicly === true}
                        initiallySharingTastingNotes={
                          batch.share_tasting_notes_publicly === true
                        }
                      />
                    )}

                    {(batch.secondary_startdate ||
                      batch.secondary_additions ||
                      batch.secondary_notes) && (
                      <>
                        
                        {batch.secondary_startdate && (
                          <p className="text-sm">
                            <strong>{t("Secondary since")}:</strong>{" "}
                            {new Date(batch.secondary_startdate).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}
                          </p>
                        )}

                        {batch.secondary_additions && (
                          <p className="text-sm whitespace-pre-line">
                            <strong>{t("Additions")}:</strong>{"\n"}
                            {formatSecondaryAdditions(batch.secondary_additions)}
                          </p>
                        )}

                        <p className="text-sm whitespace-pre-line">
                          <strong>{t("Secondary notes")}:</strong>{"\n"}
                          {batch.secondary_notes?.trim() || t("No notes")}
                        </p>
                      </>
                    )}

                    {(batch.conditioning_startdate || batch.conditioning_notes) && (
                      <section className="space-y-2 rounded-lg border border-white/10 bg-black/20 p-4">
                        <h3 className="font-semibold text-green-300">{t("Conditioning")}</h3>
                        {batch.conditioning_startdate && (
                          <p className="text-sm">
                            <strong>{t("Started")}:</strong>{" "}
                            {new Date(batch.conditioning_startdate).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}
                          </p>
                        )}
                        <p className="whitespace-pre-line text-sm">
                          <strong>{t("Notes")}:</strong>{" "}
                          {batch.conditioning_notes?.trim() || t("No notes")}
                        </p>
                      </section>
                    )}

                    <div className="mt-4 p-4 bg-white/5 border border-white/10 rounded-lg">
                      <h3 className="text-xl font-bold mb-3 text-green-300">{t("Recipe")}</h3>

                      <div className="space-y-4 text-sm whitespace-pre-wrap">
                        {batch.type === "Mead" && (
                          <>
                            <p><strong>{t("Honey")}:</strong> {batch.honey_type} – <Qty kind="kg" value={batch.honey_amount} /></p>
                            {batch.fruits?.length > 0 && (
                              <div>
                                <strong>{t("Fruits")}:</strong>
                                {batch.fruits.map((fruit: any, index: number) => (
                                  <p key={index}>{fruit.name}: {fruit.amount}{fruit.unit}</p>
                                ))}
                              </div>
                            )}
                          </>
                        )}

                        {batch.type === "Beer" && (
                          <>
                            {batch.malts?.length > 0 && (
                              <div>
                                <strong>{t("Malt additions")}:</strong>
                                {batch.malts.map((malt: any, index: number) => (
                                  <p key={index}>{malt.name}: <Qty kind="kg" value={malt.amount} /></p>
                                ))}
                              </div>
                            )}
                            {batch.hops?.length > 0 && (
                              <div>
                                <strong>{t("Hop schedule")}:</strong>
                                {batch.hops.map((hop: any, index: number) => (
                                  <p key={index}>
                                    {hop.name}: <Qty kind="g" value={hop.amount} /> @{" "}
                                    {hop.addition_type === "whirlpool"
                                      ? `${t("whirlpool")} ${hop.time} ${t("min at")} ${hop.temperature}°C`
                                      : `${hop.time} ${t("min boil")}`}
                                  </p>
                                ))}
                              </div>
                            )}
                            <p><strong>{t("Total boil time")}:</strong> {batch.boil_time} min</p>
                          </>
                        )}

                        {batch.type === "Braggot" && (
                          <>
                            {batch.malts?.length > 0 && (
                              <div>
                                <strong>{t("Malt additions")}:</strong>
                                {batch.malts.map((malt: any, index: number) => (
                                  <p key={index}>{malt.name}: <Qty kind="kg" value={malt.amount} /></p>
                                ))}
                              </div>
                            )}
                            <p><strong>{t("Boil time")}:</strong> {batch.boil_time} min</p>
                            <p><strong>{t("Honey")}:</strong> <Qty kind="kg" value={batch.honey_amount} /></p>
                          </>
                        )}

                        {(batch.type === "Cider" || batch.type === "Wine" || batch.type === "Seltzer") && (
                          <>
                            <p><strong>{t("Juice type")}:</strong> {batch.juice_type}</p>
                            <p><strong>{t("Sugar added")}:</strong> <Qty kind="kg" value={batch.sugar_amount} /></p>
                          </>
                        )}

                        {isVegetables && <VegetableDetails recipe={batch} />}

                        {batch.type === "Other" && (
                          <>
                            {batch.ingredients?.length > 0 && (
                              <div>
                                <strong>{t("Ingredients")}:</strong>
                                {batch.ingredients.map((ingredient: any, index: number) => (
                                  <p key={index}>{ingredient.name}: {ingredient.amount}{ingredient.unit}</p>
                                ))}
                              </div>
                            )}
                            {batch.steps?.length > 0 && (
                              <div>
                                <strong>{t("Process steps")}:</strong>
                                {batch.steps.map((step: string, index: number) => (
                                  <p key={index}>{index + 1}. {step}</p>
                                ))}
                              </div>
                            )}
                          </>
                        )}

                        {batch.additives && (
                          <p className="whitespace-pre-line"><strong>{t("Additives")}:</strong><br /><UnitAwareText text={batch.additives} /></p>
                        )}
                        {batch.full_process && (
                          <p className="whitespace-pre-line"><strong>{t("Full process")}:</strong><br /><UnitAwareText text={batch.full_process} /></p>
                        )}
                        {batch.notes && typeof batch.notes === "string" && (
                          <p className="whitespace-pre-line"><strong>{t("Recipe notes")}:</strong><br /><UnitAwareText text={batch.notes} /></p>
                        )}

                        {batch.oppskrift && !hasTypeSpecificRecipe(batch) && (
                          <div className="space-y-4">
                            <p><strong>{t("Legacy recipe")}:</strong></p>
                            <p>
                              {batch.oppskrift
                                .split("Ingredients:")[1]
                                ?.split("Full process:")[0]
                                ?.trim() || batch.oppskrift}
                            </p>
                            {batch.oppskrift.includes("Full process:") && (
                              <p>
                                <strong>{t("Full process")}:</strong><br />
                                {batch.oppskrift
                                  .split("Full process:")[1]
                                  ?.split("Notes:")[0]
                                  ?.trim()}
                              </p>
                            )}
                            {batch.oppskrift.includes("Notes:") && (
                              <p>
                                <strong>{t("Recipe notes")}:</strong><br />
                                {batch.oppskrift.split("Notes:")[1]?.trim()}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-6">
                      <h3 className="text-xl font-bold mb-3 text-green-300">{t("Batch notes")}</h3>

                      {batch.notesLog && batch.notesLog.length > 0 ? (
                        batch.notesLog.map((n: any) => (
                          <div
                            key={n.id}
                            className="p-4 bg-white/10 border border-white/20 rounded-xl mb-4"
                          >
                            <p className="text-sm opacity-60">
                              {new Date(n.created_at).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")}
                            </p>

                            {n.note_type === "image" && n.image_url && (
                              <Image
                                src={n.image_url}
                                alt={t("Batch note image")}
                                width={960}
                                height={720}
                                sizes="(max-width: 768px) 100vw, 768px"
                                unoptimized
                                loading="lazy"
                                className="rounded-lg mt-3"
                              />
                            )}

                            {n.note && (
                              <p className="mt-3 whitespace-pre-line"><UnitAwareText text={n.note} /></p>
                            )}
                          </div>
                        ))
                      ) : (
                        <p className="opacity-60">{t("No notes yet.")}</p>
                      )}
                    </div>

                  </div>
                )}
                </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <ConfirmDialog
          open={confirmDeleteId !== null}
          title={t("Delete batch?")}
          message={t("Are you sure you want to delete this batch? This action cannot be undone.")}
          confirmLabel={t("Delete")}
          onConfirm={async () => {
            if (!confirmDeleteId) return false;
            await deleteBatch(confirmDeleteId);
            return true;
          }}
          onCancel={() => setConfirmDeleteId(null)}
        />
        {timelapseBatch && (
          <TimelapsePlayer
            batchId={timelapseBatch.id}
            batchName={timelapseBatch.name}
            onClose={() => setTimelapseBatch(null)}
            onDeleted={() => {
              setTimelapseBatchIds((current) => new Set([...current].filter((id) => id !== timelapseBatch.id)));
              setTimelapseBatch(null);
            }}
          />
        )}

      </div>
    </main>
  );
}

export default function BatchHistoryPage() {
  const { t } = useTranslation();
  return (
    <Suspense
      fallback={
        <PageLoading as="main" className="flex min-h-screen items-center justify-center text-white">
          {t("Loading batch history…")}
        </PageLoading>
      }
    >
      <BatchHistoryContent />
    </Suspense>
  );
}
