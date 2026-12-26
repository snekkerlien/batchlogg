"use client";

import PageLoading from "@/app/components/PageLoading";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import { Qty } from "@/app/components/Units";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { saveDownload } from "@/lib/desktopDownloads";
import PageGuide from "@/app/components/PageGuide";
import PremiumPreview from "@/app/components/PremiumPreview";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { isKnownRecipeType } from "@/lib/recipes/recipeTypes";

type Batch = {
  id: string;
  name: string | null;
  type: string | null;
  status: string | null;
  startdato: string | null;
  finished_date: string | null;
  og: number | string | null;
  fg: number | string | null;
  abv: number | string | null;
  volume_l: number | string | null;
  packaged_volume_l?: number | string | null;
  recipe_snapshot?: {
    og?: number | string | null;
    abv?: number | string | null;
    volume_l?: number | string | null;
  } | null;
};

function finiteNumber(value: number | string | null) {
  if (value === null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function batchLabel(batch: Batch) {
  const name = batch.name?.trim();
  return name && name.toLowerCase() !== "null" ? name : "Unnamed batch";
}

function isFinished(batch: Batch) {
  return Boolean(batch.finished_date) ||
    ["finished", "avsluttet"].includes(String(batch.status ?? "").toLowerCase());
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function createInsightsPreview(now: Date) {
  const targets = {
    Beer: { og: 1.050, abv: 5.0, volume_l: 20, days: 24 },
    Cider: { og: 1.048, abv: 6.2, volume_l: 18, days: 35 },
    Mead: { og: 1.090, abv: 11.6, volume_l: 10, days: 62 },
  };
  const examples = [
    { name: "Sunset Pale Ale", type: "Beer", monthsAgo: 0, day: 1, og: 1.051, fg: 1.012, packaged: 18.5 },
    { name: "Midnight Porter", type: "Beer", monthsAgo: 1, day: 22, og: 1.055, fg: 1.013, packaged: 18.8 },
    { name: "Orchard Dry Cider", type: "Cider", monthsAgo: 1, day: 8, og: 1.048, fg: 1.001, packaged: 16.8, rackLoss: 0.7 },
    { name: "Coastline Pilsner", type: "Beer", monthsAgo: 2, day: 19, og: 1.048, fg: 1.010, packaged: 19 },
    { name: "Honey Blossom Mead", type: "Mead", monthsAgo: 2, day: 11, og: 1.092, fg: 1.004, packaged: 9.1, rackLoss: 0.5 },
    { name: "Harvest Amber Ale", type: "Beer", monthsAgo: 2, day: 4, og: 1.054, fg: 1.012, packaged: 18.2 },
    { name: "Windswept Wheat", type: "Beer", monthsAgo: 3, day: 16, og: 1.050, fg: 1.011, packaged: 18.6 },
    { name: "Windfall Cider", type: "Cider", monthsAgo: 4, day: 23, og: 1.050, fg: 1.002, packaged: 17, rackLoss: 0.4 },
    { name: "Northbound IPA", type: "Beer", monthsAgo: 4, day: 6, og: 1.056, fg: 1.012, packaged: 17.9 },
    { name: "Wildflower Mead", type: "Mead", monthsAgo: 6, day: 14, og: 1.089, fg: 1.003, packaged: 9.3, rackLoss: 0.3 },
    { name: "Crisp Apple Cider", type: "Cider", monthsAgo: 7, day: 10, og: 1.047, fg: 1.000, packaged: 16.5 },
    { name: "Rainy Day Stout", type: "Beer", monthsAgo: 9, day: 18, og: 1.053, fg: 1.014, packaged: 18 },
    { name: "Golden Hour Ale", type: "Beer", monthsAgo: 10, day: 12, og: 1.049, fg: 1.010, packaged: 19.2 },
  ] as const satisfies readonly {
    name: string; type: keyof typeof targets; monthsAgo: number; day: number;
    og: number; fg: number; packaged: number; rackLoss?: number;
  }[];
  const conditioningRackLosses: Record<string, number> = {};
  const batches: Batch[] = examples.map((example, index) => {
    const id = `sample-${index + 1}`;
    const { days, ...target } = targets[example.type];
    const finished = new Date(now.getFullYear(), now.getMonth() - example.monthsAgo, example.day);
    const start = new Date(finished);
    start.setDate(start.getDate() - days - (index % 3));
    if ("rackLoss" in example) conditioningRackLosses[id] = example.rackLoss;

    return {
      id,
      name: example.name,
      type: example.type,
      status: "finished",
      startdato: start.toISOString(),
      finished_date: finished.toISOString(),
      og: example.og,
      fg: example.fg,
      abv: Number(((example.og - example.fg) * 131.25).toFixed(1)),
      volume_l: target.volume_l,
      packaged_volume_l: example.packaged,
      recipe_snapshot: target,
    };
  });
  batches.push({
    id: "sample-active",
    name: "Copper Saison",
    type: "Beer",
    status: "active",
    startdato: now.toISOString(),
    finished_date: null,
    og: 1.051,
    fg: null,
    abv: null,
    volume_l: 20,
  });

  return { batches, conditioningRackLosses };
}

export default function BrewInsightsPage() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const [accountBatches, setAccountBatches] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [preview, setPreview] = useState<ReturnType<typeof createInsightsPreview> | null>(null);
  const [selectedType, setSelectedType] = useState("All");
  const [comparisonBatchIds, setComparisonBatchIds] = useState<[string, string]>([
    "",
    "",
  ]);
  const [lifecycleMigrationRequired, setLifecycleMigrationRequired] = useState(false);
  const [accountRackLosses, setAccountRackLosses] = useState<Record<string, number>>({});
  const [conditioningActivityMigrationRequired, setConditioningActivityMigrationRequired] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const {
        data: { session },
        error: sessionError,
      } = await supabaseBrowser.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) {
        router.replace("/auth/login");
        return;
      }

      const response = await fetch("/api/brew-insights", {
        cache: "no-store",
        credentials: "include",
      });
      if (response.status === 403) {
        if (active) {
          const sample = createInsightsPreview(new Date());
          setPreview(sample);
          setComparisonBatchIds([sample.batches[0]?.id ?? "", sample.batches[1]?.id ?? ""]);
        }
        return;
      }
      const result: {
        batches?: Batch[];
        lifecycleMigrationRequired?: boolean;
        conditioningRackLosses?: Record<string, number>;
        conditioningActivityMigrationRequired?: boolean;
        error?: string;
      } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load brewing insights");
      if (active) {
        setAccountBatches(result.batches ?? []);
        setLifecycleMigrationRequired(result.lifecycleMigrationRequired === true);
        setAccountRackLosses(result.conditioningRackLosses ?? {});
        setConditioningActivityMigrationRequired(
          result.conditioningActivityMigrationRequired === true
        );
      }

    }

    load()
      .catch((loadError) => {
        console.error("Could not load brewing insights", loadError);
        if (active) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const premiumRequired = preview !== null;
  const batches = preview?.batches ?? accountBatches;
  const conditioningRackLosses = preview?.conditioningRackLosses ?? accountRackLosses;
  const SectionHeading = premiumRequired ? "h3" : "h2";
  const typeLabel = (type: string) => isKnownRecipeType(type) ? t(type) : type;
  const displayDate = (date: string) => new Date(date).toLocaleDateString(language);
  const visibleBatches =
    selectedType === "All" ? batches : batches.filter((batch) => batch.type === selectedType);
  const completed = visibleBatches.filter(isFinished);
  const visibleRackLossRecorded = visibleBatches.some((batch) =>
    Object.prototype.hasOwnProperty.call(conditioningRackLosses, batch.id)
  );
  const totalConditioningRackLoss = visibleBatches.reduce(
    (total, batch) => total + (conditioningRackLosses[batch.id] ?? 0),
    0
  );
  const comparisonBatches = comparisonBatchIds.map(
    (batchId) => batches.find((batch) => batch.id === batchId) ?? null
  );
  const comparisonRows = [
    {
      label: t("Brew type"),
      values: comparisonBatches.map((batch) => batch?.type ? typeLabel(batch.type) : "—"),
    },
    {
      label: t("Status"),
      values: comparisonBatches.map((batch) => {
        if (batch?.status === "finished") return t("Finished");
        if (batch?.status === "active") return t("Active");
        return batch?.status || "—";
      }),
    },
    {
      label: t("Started"),
      values: comparisonBatches.map((batch) =>
        batch?.startdato ? displayDate(batch.startdato) : "—"
      ),
    },
    {
      label: t("Finished"),
      values: comparisonBatches.map((batch) =>
        batch?.finished_date
          ? displayDate(batch.finished_date)
          : "—"
      ),
    },
    {
      label: t("Original gravity · target"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.recipe_snapshot?.og ?? null);
        return value === null ? "—" : value.toFixed(3);
      }),
    },
    {
      label: t("Original gravity · actual"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.og ?? null);
        return value === null ? "—" : value.toFixed(3);
      }),
    },
    {
      label: t("Final gravity"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.fg ?? null);
        return value === null ? "—" : value.toFixed(3);
      }),
    },
    {
      label: t("ABV · target"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.recipe_snapshot?.abv ?? null);
        return value === null ? "—" : `${value.toFixed(1)}%`;
      }),
    },
    {
      label: t("ABV · actual"),
      values: comparisonBatches.map((batch) => {
        const storedAbv = finiteNumber(batch?.abv ?? null);
        const og = finiteNumber(batch?.og ?? null);
        const fg = finiteNumber(batch?.fg ?? null);
        const value =
          storedAbv ??
          (og !== null && fg !== null && og >= fg ? (og - fg) * 131.25 : null);
        return value === null ? "—" : `${value.toFixed(1)}%`;
      }),
    },
    {
      label: t("Planned volume"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.recipe_snapshot?.volume_l ?? null);
        return value === null ? "—" : `${value.toFixed(1)} L`;
      }),
    },
    {
      label: t("Batch volume"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.volume_l ?? null);
        return value === null ? "—" : `${value.toFixed(1)} L`;
      }),
    },
    {
      label: t("Packaged volume"),
      values: comparisonBatches.map((batch) => {
        const value = finiteNumber(batch?.packaged_volume_l ?? null);
        return value === null ? "—" : `${value.toFixed(1)} L`;
      }),
    },
    {
      label: t("Recorded conditioning racking loss"),
      values: comparisonBatches.map((batch) =>
        batch && Object.prototype.hasOwnProperty.call(conditioningRackLosses, batch.id)
          ? `${conditioningRackLosses[batch.id].toFixed(2)} L`
          : "—"
      ),
    },
  ];
  const durations = completed.flatMap((batch) => {
    if (!batch.startdato || !batch.finished_date) return [];
    const start = new Date(batch.startdato).getTime();
    const finish = new Date(batch.finished_date).getTime();
    const days = (finish - start) / (24 * 60 * 60 * 1000);
    return Number.isFinite(days) && days >= 0 ? [days] : [];
  });
  const abvValues = completed.flatMap((batch) => {
    const storedAbv = finiteNumber(batch.abv);
    if (storedAbv !== null && storedAbv >= 0) return [storedAbv];
    const og = finiteNumber(batch.og);
    const fg = finiteNumber(batch.fg);
    return og !== null && fg !== null && og >= fg ? [(og - fg) * 131.25] : [];
  });
  const avgDuration = durations.length
    ? durations.reduce((total, duration) => total + duration, 0) / durations.length
    : null;
  const avgAbv = abvValues.length
    ? abvValues.reduce((total, abv) => total + abv, 0) / abvValues.length
    : null;
  const totalVolume = visibleBatches.reduce(
    (total, batch) => total + (finiteNumber(batch.volume_l) ?? 0),
    0
  );
  const totalPackagedVolume = visibleBatches.reduce(
    (total, batch) => total + (finiteNumber(batch.packaged_volume_l ?? null) ?? 0),
    0
  );

  const typeStats = [...batches.reduce((stats, batch) => {
    const type = batch.type?.trim() || "Other";
    const current = stats.get(type) ?? {
      type,
      count: 0,
      volume: 0,
      completed: 0,
      conditioningRackLoss: 0,
      hasConditioningRackLoss: false,
    };
    current.count += 1;
    current.volume += finiteNumber(batch.volume_l) ?? 0;
    current.completed += isFinished(batch) ? 1 : 0;
    if (Object.prototype.hasOwnProperty.call(conditioningRackLosses, batch.id)) {
      current.conditioningRackLoss += conditioningRackLosses[batch.id];
      current.hasConditioningRackLoss = true;
    }
    stats.set(type, current);
    return stats;
  }, new Map<string, {
    type: string;
    count: number;
    volume: number;
    completed: number;
    conditioningRackLoss: number;
    hasConditioningRackLoss: boolean;
  }>()).values()]
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));

  const monthlyFinished = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, index) =>
      new Date(now.getFullYear(), now.getMonth() - 11 + index, 1)
    );
    const counts = new Map(months.map((month) => [monthKey(month), 0]));
    for (const batch of visibleBatches.filter(isFinished)) {
      const dateValue = batch.finished_date || batch.startdato;
      if (!dateValue) continue;
      const date = new Date(dateValue);
      if (Number.isFinite(date.getTime())) {
        const key = monthKey(date);
        if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return months.map((month) => ({
      date: month,
      count: counts.get(monthKey(month)) ?? 0,
    }));
  }, [visibleBatches]);
  const attenuationValues = completed.flatMap((batch) => {
    const og = finiteNumber(batch.og);
    const fg = finiteNumber(batch.fg);
    if (og === null || fg === null || og <= 1 || fg > og) return [];
    return [((og - fg) / (og - 1)) * 100];
  });
  const averageAttenuation = attenuationValues.length
    ? attenuationValues.reduce((sum, value) => sum + value, 0) / attenuationValues.length
    : null;
  const packagedYieldValues = completed.flatMap((batch) => {
    const plannedVolume = finiteNumber(batch.volume_l);
    const packagedVolume = finiteNumber(batch.packaged_volume_l ?? null);
    if (
      plannedVolume === null ||
      packagedVolume === null ||
      plannedVolume <= 0 ||
      packagedVolume < 0
    ) {
      return [];
    }
    return [(packagedVolume / plannedVolume) * 100];
  });
  const averagePackagedYield = packagedYieldValues.length
    ? packagedYieldValues.reduce((sum, value) => sum + value, 0) /
      packagedYieldValues.length
    : null;
  const ogVarianceValues = completed.flatMap((batch) => {
    const actual = finiteNumber(batch.og);
    const planned = finiteNumber(batch.recipe_snapshot?.og ?? null);
    return actual !== null && planned !== null ? [actual - planned] : [];
  });
  const averageOgVariance = ogVarianceValues.length
    ? ogVarianceValues.reduce((sum, value) => sum + value, 0) /
      ogVarianceValues.length
    : null;
  const abvVarianceValues = completed.flatMap((batch) => {
    const actual = finiteNumber(batch.abv);
    const planned = finiteNumber(batch.recipe_snapshot?.abv ?? null);
    return actual !== null && planned !== null ? [actual - planned] : [];
  });
  const averageAbvVariance = abvVarianceValues.length
    ? abvVarianceValues.reduce((sum, value) => sum + value, 0) /
      abvVarianceValues.length
    : null;

  async function downloadCsv() {
    const rows = [
      ["Batch", "Type", "Status", "Started", "Finished", "OG", "FG", "ABV", "Planned volume (L)", "Packaged volume (L)", "Conditioning racking loss (L)"],
      ...visibleBatches.map((batch) => [
        batch.name ?? "",
        batch.type ?? "",
        batch.status ?? "",
        batch.startdato ?? "",
        batch.finished_date ?? "",
        batch.og ?? "",
        batch.fg ?? "",
        batch.abv ?? "",
        batch.volume_l ?? "",
        batch.packaged_volume_l ?? "",
        Object.prototype.hasOwnProperty.call(conditioningRackLosses, batch.id)
          ? conditioningRackLosses[batch.id].toFixed(2)
          : "",
      ]),
    ];
    const csv = rows
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    await saveDownload(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
      "batchlogg-brewing-insights.csv"
    );
  }

  const monthlyChart = (
    <section className={`rounded-xl border p-4 sm:p-6 ${premiumRequired ? "col-span-full border-green-400/25 bg-gradient-to-b from-green-500/10 to-white/5 lg:col-span-3 lg:row-span-2" : "mt-8 border-white/10 bg-white/5"}`}>
      <SectionHeading className="mb-1 text-lg font-semibold text-green-300">{t("Finished batches by month")}</SectionHeading>
      <p className="mb-5 text-sm text-white/65">{t("Last 12 months, based on finish date (or start date when no finish date was recorded).")}</p>
      <FinishedBatchChart months={monthlyFinished} />
    </section>
  );
  const DashboardFrame = premiumRequired ? PremiumPreview : Fragment;

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-5xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20">
          <BackButton />
        </div>
        <div className="absolute right-4 top-3 z-20">
          <MenuOverlay current="brew-insights" />
        </div>
        <PageHeading
          title={t("Brewing insights")}
          subtitle={premiumRequired ? t("Explore a sample brewing history.") : t("Private trends from the batches you’ve logged.")}
        />

        {premiumRequired ? (
          <div className="rounded-xl border border-green-400/20 bg-green-500/10 p-6 text-center">
            <p className="text-white/80">{t("Brewing insights are part of Batchlogg Premium.")}</p>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-white/65">
              {t("Compare results with recipe targets, spot patterns in ABV and brew time, and follow how your brewing changes across batches.")}
            </p>
            <Link href="/premium" className="mt-4 inline-block rounded-lg bg-green-700 px-5 py-3 font-semibold hover:bg-green-600">{t("Explore Premium")}</Link>
          </div>
        ) : loadFailed && (
          <p role="alert" className="mb-5 rounded-lg bg-red-950/50 p-3 text-center text-red-200">
            {t("Your brewing analytics could not be loaded. Please try again.")}
          </p>
        )}
        {!premiumRequired && lifecycleMigrationRequired && (
          <p role="status" className="mb-5 rounded-lg border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">
            {t("Packaging and recipe-result comparisons will appear after the batch lifecycle database migration is applied. Existing insights remain available.")}
          </p>
        )}
        {!premiumRequired && conditioningActivityMigrationRequired && (
          <p role="status" className="mb-5 rounded-lg border border-amber-400/30 bg-amber-950/30 p-3 text-sm text-amber-100">
            {t("Conditioning activity analytics will appear after the conditioning database migration is applied.")}
          </p>
        )}
        {!premiumRequired && loading ? (
          <PageLoading as="p" className="py-12 text-center text-white/60">{t("Loading your brewing history…")}</PageLoading>
        ) : !premiumRequired && batches.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center">
            <p className="text-white/70">{t("Log a batch to start building your brewing insights.")}</p>
            <button
              type="button"
              onClick={() => router.push("/dashboard")}
              className="mt-4 rounded-lg border border-green-500 bg-green-700 px-4 py-2 font-semibold hover:bg-green-600"
            >
              {t("Go to dashboard")}
            </button>
          </div>
        ) : (
          <DashboardFrame>
            {premiumRequired && (
              <p className="mb-4 text-sm text-white/75">
                {t("Try the brew type filters and compare two sample batches. The preview does not use your brewing records.")}
              </p>
            )}
            <section className={`${premiumRequired ? "" : "mt-8 "}rounded-xl border border-white/10 bg-white/5 p-4`}>
              <div className="flex w-full flex-wrap items-center justify-center gap-2 sm:justify-start" role="group" aria-label={t("Analyze batch type")}>
                {["All", ...new Set(batches.map((batch) => batch.type).filter((type): type is string => Boolean(type))).values()].map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setSelectedType(type)}
                    aria-pressed={selectedType === type}
                    className={`rounded-lg border px-3 py-2 text-center text-sm ${
                      selectedType === type
                        ? "border-green-500 bg-green-700"
                        : "border-white/20 bg-white/10 hover:bg-white/20"
                    }`}
                  >
                    {type === "All" ? t("All types") : typeLabel(type)}
                  </button>
                ))}
                {!premiumRequired && (
                  <button type="button" onClick={downloadCsv} className="mx-auto shrink-0 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20 sm:ml-auto sm:mr-0">
                    {t("Export CSV")}
                  </button>
                )}
              </div>
            </section>

            <section aria-label={t("Brewing summary")} className={`mt-4 grid grid-cols-2 gap-3 ${premiumRequired ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-4 xl:grid-cols-10"}`}>
              {premiumRequired && monthlyChart}
              <Metric label={t("Batches logged")} value={visibleBatches.length.toString()} />
              <Metric label={t("Finished batches")} value={completed.length.toString()} />
              <Metric label={t("Total packaged volume")} value={totalPackagedVolume > 0 ? `${totalPackagedVolume.toFixed(1)} L` : "—"} />
              <Metric label={t("Average final ABV")} value={avgAbv === null ? "—" : `${avgAbv.toFixed(1)}%`} />
              <Metric
                label={t("Recorded conditioning racking loss")}
                value={
                  conditioningActivityMigrationRequired || !visibleRackLossRecorded
                    ? "—"
                    : `${totalConditioningRackLoss.toFixed(2)} L`
                }
              />
              <Metric label={t("Average time to finish")} value={avgDuration === null ? "—" : `${avgDuration.toFixed(0)} ${t("days")}`} />
              <Metric label={t("Average attenuation")} value={averageAttenuation === null ? "—" : `${averageAttenuation.toFixed(1)}%`} />
              <Metric label={t("Average packaged yield")} value={averagePackagedYield === null ? "—" : `${averagePackagedYield.toFixed(1)}%`} />
              <Metric label={t("Average OG vs recipe")} value={averageOgVariance === null ? "—" : `${averageOgVariance >= 0 ? "+" : ""}${averageOgVariance.toFixed(3)}`} />
              <Metric label={t("Average ABV vs recipe")} value={averageAbvVariance === null ? "—" : `${averageAbvVariance >= 0 ? "+" : ""}${averageAbvVariance.toFixed(1)} pp`} />
            </section>
            {visibleRackLossRecorded && (
              <p className="mt-2 text-xs text-white/50">
                {t("Racking loss totals include only loss amounts explicitly recorded for each transfer.")}
              </p>
            )}

            <section
              aria-labelledby="compare-batches-title"
              className="mt-8 rounded-xl border border-white/10 bg-white/5 p-4 sm:p-6"
            >
              <div>
                <SectionHeading
                  id="compare-batches-title"
                  className="text-lg font-semibold text-green-300"
                >
                  {t("Compare batches")}
                </SectionHeading>
                <p className="mt-1 text-sm text-white/55">
                  {t("Choose two batches to compare their recipe targets and recorded results.")}
                </p>
              </div>
              {batches.length < 2 ? (
                <p className="mt-4 rounded-lg bg-black/20 p-4 text-sm text-white/60">
                  {t("Log at least two batches to compare them here.")}
                </p>
              ) : (
                <>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {comparisonBatchIds.map((selectedId, index) => (
                      <label
                        key={index}
                        className="block text-sm font-medium text-white/75"
                      >
                        {t("Batch")} {index + 1}
                        <select
                          value={selectedId}
                          onChange={(event) =>
                            setComparisonBatchIds((current) => {
                              const next: [string, string] = [...current];
                              next[index] = event.target.value;
                              return next;
                            })
                          }
                          className="mt-2 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-white"
                        >
                          <option value="">{t("Choose a batch")}</option>
                          {batches.map((batch) => (
                            <option
                              key={batch.id}
                              value={batch.id}
                              disabled={
                                comparisonBatchIds[1 - index] === batch.id
                              }
                            >
                              {batchLabel(batch)}
                              {batch.finished_date
                                ? ` · ${displayDate(batch.finished_date)}`
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  {comparisonBatches.every(Boolean) && (
                    <div className="mt-5 overflow-x-auto rounded-lg border border-white/10">
                      <table className={`w-full text-left text-sm ${premiumRequired ? "table-fixed [overflow-wrap:anywhere]" : "min-w-[34rem]"}`}>
                        <thead className="bg-black/25">
                          <tr>
                            <th scope="col" className="px-2 py-3 font-medium text-white/55 sm:px-3">
                              {t("Measurement")}
                            </th>
                            {comparisonBatches.map((batch) => (
                              <th
                                key={batch?.id}
                                scope="col"
                                className="px-2 py-3 font-semibold text-green-200 sm:px-3"
                              >
                                {batch ? batchLabel(batch) : t("Unnamed batch")}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {comparisonRows.map((row) => (
                            <tr
                              key={row.label}
                              className="border-t border-white/10"
                            >
                              <th
                                scope="row"
                                className="px-2 py-2.5 font-medium text-white/65 sm:px-3"
                              >
                                {row.label}
                              </th>
                              {row.values.map((value, index) => (
                                <td
                                  key={comparisonBatches[index]?.id}
                                  className="px-2 py-2.5 text-white/85 sm:px-3"
                                >
                                  {value}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </section>

            {!premiumRequired && monthlyChart}

            <section className="mt-8 rounded-xl border border-white/10 bg-white/5 p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <SectionHeading className="text-lg font-semibold text-green-300">{t("By brew type")}</SectionHeading>
                  <p className="text-sm text-white/55">
                    {totalVolume > 0 ? <>{t("Logged volume:")} <Qty kind="volume" value={totalVolume} /></> : t("Volume is shown when recorded.")}
                  </p>
                </div>
                <span className="text-xs text-white/45">{t("Totals include active and finished batches")}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left text-sm">
                  <thead className="border-b border-white/10 text-white/55">
                    <tr>
                      <th scope="col" className="py-2 pr-3 font-medium">{t("Type")}</th>
                      <th scope="col" className="py-2 px-3 text-right font-medium">{t("Batches")}</th>
                      <th scope="col" className="py-2 px-3 text-right font-medium">{t("Finished")}</th>
                      <th scope="col" className="py-2 pl-3 text-right font-medium">{t("Volume")}</th>
                      <th scope="col" className="py-2 pl-3 text-right font-medium">{t("Rack loss")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {typeStats.map((stat) => (
                      <tr key={stat.type} className="border-b border-white/5 last:border-0">
                        <th scope="row" className="py-3 pr-3 font-medium">{typeLabel(stat.type)}</th>
                        <td className="py-3 px-3 text-right">{stat.count}</td>
                        <td className="py-3 px-3 text-right">{stat.completed}</td>
                        <td className="py-3 pl-3 text-right"><Qty kind="volume" value={stat.volume} /></td>
                        <td className="py-3 pl-3 text-right">
                          {conditioningActivityMigrationRequired || !stat.hasConditioningRackLoss
                            ? "—"
                            : <Qty kind="volume" value={stat.conditioningRackLoss} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-8">
              <SectionHeading className="mb-3 text-lg font-semibold text-green-300">{t("Recent finished batches")}</SectionHeading>
              <ul className="space-y-2">
                {completed.slice(0, premiumRequired ? 4 : 8).map((batch) => {
                  const abv = finiteNumber(batch.abv) ??
                    (() => {
                      const og = finiteNumber(batch.og);
                      const fg = finiteNumber(batch.fg);
                      return og !== null && fg !== null && og >= fg ? (og - fg) * 131.25 : null;
                    })();
                  return (
                    <li key={batch.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/5 p-3">
                      <div className="min-w-0">
                        <span className="font-medium">{batchLabel(batch)}</span>
                        <span className="mt-1 block text-sm text-white/60">
                          {[batch.type ? typeLabel(batch.type) : null, batch.finished_date ? displayDate(batch.finished_date) : null, abv === null ? null : `${abv.toFixed(1)}% ABV`]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                      {!premiumRequired && (
                        <Link
                          href={`/brew-insights/${encodeURIComponent(batch.id)}`}
                          className="shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white"
                        >
                          {t("View batch insights")}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </DashboardFrame>
        )}
      </div>
      <PageGuide
        buttonLabel={t("Brewing insights guide")}
        eyebrow={t("Learn from your brewing history")}
        title={t("Your brewing insights, explained.")}
        description={t("Use your recorded batches to spot patterns, compare results with recipe targets, and see how your brewing changes over time.")}
        sectionHeading={t("Explore your insights")}
        illustration="insights"
        footer={t("Insights are based on the batch details you have recorded.")}
        sections={[
          {
            title: t("Filter by brew type"),
            description: t("Focus the summary and monthly trends on one beverage type or view them all."),
          },
          {
            title: t("Read the summary"),
            description: t("Review batch counts, average results, finish times, and recipe-target differences."),
          },
          {
            title: t("Compare two batches"),
            description: t("Choose specific batches to compare their planned targets with recorded results."),
          },
          {
            title: t("Explore trends"),
            description: t("Use the monthly chart and brew-type breakdown to see how your batches add up."),
          },
          {
            title: t("Review finished batches"),
            description: t("Open a batch’s results to see its measurements and outcome, add tasting notes, or set a tasting reminder under Bottle aging."),
          },
          {
            title: t("Export your data"),
            description: t("Use Export CSV to save the brewing-insights batch summary."),
          },
        ]}
      />
    </main>
  );
}

function FinishedBatchChart({ months }: { months: { date: Date; count: number }[] }) {
  const { t, language } = useTranslation();
  const maxCount = Math.max(1, ...months.map(({ count }) => count));
  const formatMonth = new Intl.DateTimeFormat(language, { month: "short" });
  const bars = months.map(({ date, count }) => ({
    key: monthKey(date),
    month: formatMonth.format(date),
    count,
  }));

  return (
    <div
      role="img"
      aria-label={`${t("Finished batches per month")}: ${bars.map(({ month, count }) => `${month} ${count}`).join(", ")}`}
      className="grid grid-cols-6 gap-2 sm:grid-cols-12"
    >
      {bars.map(({ key, month, count }) => (
        <div key={key} className="flex min-w-0 flex-col items-center gap-2">
          <span className="text-xs text-white/60">{count}</span>
          <div className="flex h-28 w-full items-end rounded bg-black/30 p-1">
            <div
              className="w-full rounded-sm bg-green-500/80"
              style={{ height: `${Math.max(count ? 8 : 0, (count / maxCount) * 100)}%` }}
            />
          </div>
          <span className="text-xs text-white/60">{month}</span>
        </div>
      ))}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-center">
      <p className="text-xs text-white/55">{label}</p>
      <p className="mt-2 text-xl font-semibold text-green-200">{value}</p>
    </div>
  );
}
