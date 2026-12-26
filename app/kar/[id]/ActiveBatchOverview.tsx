"use client";

import type { ReactNode } from "react";
import type { Batch } from "@/app/types/batchTypes";
import { Qty } from "@/app/components/Units";
import BeerColorGlass from "@/app/components/BeerColorGlass";
import BitternessMeter from "@/app/components/BitternessMeter";
import { currentVolume, rackingLoss } from "@/lib/brewing/batchVolume";
import { readVegetableProcess, VEGETABLES } from "@/lib/recipes/vegetables";
import { useTranslation } from "@/lib/i18n/useTranslation";

type ActiveBatchOverviewProps = {
  batch: Pick<Batch, "startdato" | "volume_l" | "og" | "type" | "status"> &
    Partial<Pick<Batch, "beer_style" | "ibu" | "ebc" | "brew_process" | "secondary_volume_l" | "conditioning_volume_l">> & {
      batchnummer?: string | number;
    };
  secondary?: boolean;
};

function daysSince(date: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86400000));
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-white/50">{label}</dt>
      <dd className="mt-1 font-semibold text-white">{children}</dd>
    </div>
  );
}

export default function ActiveBatchOverview({
  batch,
  secondary = false,
}: ActiveBatchOverviewProps) {
  const { t } = useTranslation();
  const startDate = new Date(batch.startdato);
  const age = daysSince(batch.startdato);
  const status = batch.status.toLocaleLowerCase();
  const isFinished = ["ferdig", "finished", "avsluttet"].includes(status);
  const isConditioning = status === "conditioning";
  const isVegetables = batch.type === VEGETABLES;
  const days = isVegetables ? readVegetableProcess(batch.brew_process).days : null;
  const isSecondary = secondary || ["sekundær", "secondary"].includes(status);

  return (
    <section aria-label={t("Batch overview")} className="mb-5">
      <h3 className="mb-3 text-lg font-semibold text-green-300">{t("Batch at a glance")}</h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {batch.batchnummer != null && <Metric label={t("Batch ID")}>{batch.batchnummer}</Metric>}
        <Metric label={t("Started")}>
          {startDate.toLocaleDateString("en-US")}
          <span className="block text-xs font-normal text-white/55">
            {age} {t(age === 1 ? "day" : "days")} {t("ago")}
          </span>
        </Metric>
        <Metric label={t("Batch volume")}>
          <Qty kind="volume" value={currentVolume(batch)} />
          {rackingLoss(batch) > 0 && (
            <span className="block text-xs font-normal text-white/55">
              {t("Transfer loss:")} <Qty kind="volume" value={rackingLoss(batch)} />
            </span>
          )}
        </Metric>
        {!isVegetables && <Metric label={t("Original gravity")}>{Number(batch.og).toFixed(3)}</Metric>}
        {days !== null && !isFinished && (
          <Metric label={t("Planned finish")}>{new Date(startDate.getTime() + days * 86_400_000).toLocaleDateString("en-US")}</Metric>
        )}
        {batch.type === "Beer" && batch.beer_style && (
          <Metric label={t("Beer style")}>{batch.beer_style}</Metric>
        )}
        <Metric label={t("Fermentation stage")}>
          {isFinished
            ? t("Finished")
            : isConditioning
            ? t("Conditioning")
              : isSecondary
                ? t("Secondary fermentation")
                : t(isVegetables ? "Fermenting" : "Primary fermentation")}
        </Metric>
        {(batch.type === "Beer" || batch.type === "Braggot") && batch.ibu != null && (
          <Metric label={t("Bitterness")}><BitternessMeter ibu={Number(batch.ibu)} /></Metric>
        )}
        {(batch.type === "Beer" || batch.type === "Braggot") && batch.ebc != null && (
          <Metric label={t("Color")}>
            <span className="flex min-h-[5.5rem] items-start">
              <span className="flex items-baseline gap-1.5">
                <span className="text-xl font-bold leading-none tracking-tight text-white">
                  {Number(batch.ebc).toFixed(0)}
                </span>
                <span className="text-xs font-medium text-white/50">EBC</span>
              </span>
              <span className="flex flex-1 items-center justify-center">
                <BeerColorGlass ebc={Number(batch.ebc)} />
              </span>
            </span>
          </Metric>
        )}
      </dl>
      {(batch.type === "Beer" || batch.type === "Braggot") && batch.ibu != null && (
        <p className="mt-3 text-xs text-white/45">
          {t("Bitterness is a guide; sweetness and style affect perception.")}
        </p>
      )}
    </section>
  );
}
