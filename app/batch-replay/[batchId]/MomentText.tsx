"use client";

import PublicMentionText from "@/app/components/PublicMentionText";
import { Qty, UnitAwareText, useUnits } from "@/app/components/Units";
import { conditioningEntryLabels } from "@/lib/brewing/conditioningLabels";
import type { ReplayData, ReplayMoment } from "@/lib/brewing/replay";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { formatSecondaryAdditions } from "@/lib/recipes/secondaryAdditions";

export function useMomentTitle() {
  const { t } = useTranslation();
  return (moment: ReplayMoment) => {
    switch (moment.kind) {
      case "brew_day": return t("Batch started");
      case "fermenting": return t("Fermentation has started");
      case "gravity": return t("Gravity {gravity}").replace("{gravity}", moment.sg.toFixed(3));
      case "note": return t("Note");
      case "photo": return t("Photo");
      case "tasting": return t("Tasting");
      case "dry_hop": return t("Dry hopped");
      case "cold_crash": return t("Cold crash started");
      case "cold_crash_done": return t("Cold crash done");
      case "secondary": return t("Moved to secondary");
      case "conditioning": return t("Conditioning started");
      case "conditioning_entry": return t(conditioningEntryLabels[moment.type] ?? "Conditioning action");
      case "split": return t("Batch was split");
      case "split_from": return t("Split from the original batch");
      case "packaged": return t("Packaged and finished");
    }
  };
}

export function useTemperatureText() {
  const { system } = useUnits();
  return (temperatureC: number) =>
    system === "imperial" ? `${((temperatureC * 9) / 5 + 32).toFixed(1)} °F` : `${temperatureC.toFixed(1)} °C`;
}

/** What happened, under the title of the moment. */
export function MomentDetails({ moment, data }: { moment: ReplayMoment; data: ReplayData }) {
  const { t } = useTranslation();
  const temperatureText = useTemperatureText();
  const { batch } = data;
  const additions = moment.kind === "secondary" ? formatSecondaryAdditions(moment.additions) : "";
  return (
    <>
      {moment.kind === "brew_day" && (
        <p>
          {batch.volume_l !== null && <Qty kind="volume" value={batch.volume_l} />}
          {batch.volume_l !== null && batch.og !== null && " · "}
          {batch.og !== null && `${t("Original gravity")} ${batch.og.toFixed(3)}`}
        </p>
      )}
      {moment.kind === "fermenting" && (
        <p>{t("Gravity has dropped to {gravity}.").replace("{gravity}", moment.sg.toFixed(3))}</p>
      )}
      {(moment.kind === "gravity" || moment.kind === "cold_crash") && moment.temperatureC !== null && (
        <p>{temperatureText(moment.temperatureC)}</p>
      )}
      {moment.kind === "dry_hop" && (
        <ul>
          {moment.hops.map((hop, index) => (
            <li key={index}>
              {hop.name}
              {hop.amount !== null && <> · <Qty kind="g" value={hop.amount} /></>}
            </li>
          ))}
        </ul>
      )}
      {additions && <p className="whitespace-pre-wrap"><UnitAwareText text={additions} /></p>}
      {moment.kind === "packaged" && batch.packaged_volume_l !== null && (
        <p><Qty kind="volume" value={batch.packaged_volume_l} /></p>
      )}
      {"text" in moment && moment.text && (
        <p className="whitespace-pre-wrap break-words"><PublicMentionText text={moment.text} unitAware /></p>
      )}
    </>
  );
}
