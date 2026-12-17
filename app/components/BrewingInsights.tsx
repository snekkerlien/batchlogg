"use client";

import { Qty } from "@/app/components/Units";
import type { BrewingInsights as BrewingInsightsData } from "@/lib/brewing/brewingInsights";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function BrewingInsights({
  insights,
  ratingsAvailable,
  loading,
  error,
  onRetry,
}: {
  insights: BrewingInsightsData | null;
  ratingsAvailable: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const { t, language } = useTranslation();

  const monthName = insights?.mostActiveMonth
    ? new Intl.DateTimeFormat(language === "nb" ? "nb-NO" : "en-GB", {
        month: "long",
      }).format(new Date(Date.UTC(2020, insights.mostActiveMonth.month - 1, 15)))
    : null;
  const dateLabel = insights?.firstRecordedBatch
    ? new Date(`${insights.firstRecordedBatch.date}T12:00:00.000Z`).toLocaleDateString(
        language === "nb" ? "nb-NO" : "en-GB"
      )
    : null;

  return (
    <section
      aria-labelledby="brewing-insights-heading"
      className="mb-8 rounded-xl border border-white/10 bg-white/5 p-5"
    >
      <h2
        id="brewing-insights-heading"
        className="mb-4 text-xl font-semibold text-green-200"
      >
        {t("Brewing Insights")}
      </h2>
      {loading ? (
        <p className="text-sm text-white/60">{t("Loading brewing insights…")}</p>
      ) : error ? (
        <div role="alert" className="text-sm text-amber-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 underline"
          >
            {t("Try again")}
          </button>
        </div>
      ) : !insights || insights.totalBatches === 0 ? (
        <p className="text-sm text-white/65">
          {t("Record a batch to start building your brewing story.")}
        </p>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2">
            <InsightCard
              label={t("Favorite brew type")}
              value={insights.favoriteBrewType?.name ?? "—"}
              detail={
                insights.favoriteBrewType
                  ? `${insights.favoriteBrewType.count} ${t(
                      insights.favoriteBrewType.count === 1 ? "batch" : "batches"
                    )}`
                  : undefined
              }
            />
            <InsightCard
              label={t("Most brewed recipe")}
              value={insights.mostBrewedRecipe?.name ?? "—"}
              detail={
                insights.mostBrewedRecipe
                  ? `${insights.mostBrewedRecipe.count} ${t(
                      insights.mostBrewedRecipe.count === 1 ? "batch" : "batches"
                    )}`
                  : undefined
              }
            />
            <InsightCard
              label={t("Most used yeast")}
              value={insights.mostUsedYeast?.name ?? "—"}
              detail={
                insights.mostUsedYeast
                  ? `${insights.mostUsedYeast.count} ${t(
                      insights.mostUsedYeast.count === 1 ? "batch" : "batches"
                    )}`
                  : undefined
              }
            />
            <InsightCard
              label={t("Most used ingredient")}
              value={insights.mostUsedIngredient?.name ?? "—"}
              detail={
                insights.mostUsedIngredient
                  ? `${insights.mostUsedIngredient.count} ${t(
                      insights.mostUsedIngredient.count === 1 ? "batch" : "batches"
                    )}`
                  : undefined
              }
            />
            <div className="rounded-lg border border-white/10 bg-black/20 p-4">
              <dt className="text-sm text-white/60">{t("Total volume brewed")}</dt>
              <dd className="mt-1 text-lg font-semibold text-white">
                <Qty kind="volume" value={insights.totalVolumeL} />
              </dd>
            </div>
            <InsightCard
              label={t("First recorded batch")}
              value={insights.firstRecordedBatch?.name || t("Batch")}
              detail={dateLabel ?? undefined}
            />
            <InsightCard
              label={t("Most active brewing month")}
              value={monthName ?? "—"}
              detail={
                insights.mostActiveMonth
                  ? `${insights.mostActiveMonth.count} ${t(
                      insights.mostActiveMonth.count === 1 ? "batch" : "batches"
                    )}`
                  : undefined
              }
            />
            <InsightCard
              label={t("Highest-rated batch")}
              value={
                insights.highestRatedBatch
                  ? `${insights.highestRatedBatch.name === "Batch"
                      ? t("Batch")
                      : insights.highestRatedBatch.name} · ${insights.highestRatedBatch.rating} / 5`
                  : "—"
              }
            />
            <InsightCard
              label={t("Highest-rated recipe")}
              value={
                insights.highestRatedRecipe
                  ? `${insights.highestRatedRecipe.name} · ${insights.highestRatedRecipe.rating.toFixed(1)} / 5`
                  : "—"
              }
              detail={
                insights.highestRatedRecipe
                  ? `${insights.highestRatedRecipe.count} ${t(
                      insights.highestRatedRecipe.count === 1 ? "rated batch" : "rated batches"
                    )} · ${t("Average of your rated batches")}`
                  : undefined
              }
            />
            <InsightCard
              label={t("Average batch rating")}
              value={
                insights.averageBatchRating === null
                  ? "—"
                  : `${insights.averageBatchRating.toFixed(1)} / 5`
              }
              detail={
                insights.ratedBatchCount
                  ? `${insights.ratedBatchCount} ${t(
                      insights.ratedBatchCount === 1 ? "rated batch" : "rated batches"
                    )}`
                  : undefined
              }
            />
          </dl>
          <p className="mt-4 text-xs text-white/50">
            {ratingsAvailable
              ? t("Rate finished batches to build rating insights.")
              : t("Ratings are unavailable until the batch ratings migration is applied.")}
          </p>
        </>
      )}
    </section>
  );
}

function InsightCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-4">
      <dt className="text-sm text-white/60">{label}</dt>
      <dd className="mt-1 break-words text-lg font-semibold text-white">{value}</dd>
      {detail && <p className="mt-1 text-xs text-white/50">{detail}</p>}
    </div>
  );
}
