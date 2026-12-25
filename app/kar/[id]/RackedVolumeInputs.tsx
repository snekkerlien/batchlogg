"use client";

import { UnitInput, UnitSymbol } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Props = {
  batch: {
    status: string;
    secondary_startdate?: string | null;
    secondary_volume_l?: number | null;
    conditioning_volume_l?: number | null;
  };
};

/** The volumes after racking, for correcting them when editing the batch. */
export default function RackedVolumeInputs({ batch }: Props) {
  const { t } = useTranslation();
  const fields = [
    ...(batch.secondary_startdate
      ? [{ name: "secondary_volume_l", label: t("Volume moved to secondary (optional)"), value: batch.secondary_volume_l }]
      : []),
    ...(batch.status === "Conditioning"
      ? [{ name: "conditioning_volume_l", label: t("Volume moved to conditioning (optional)"), value: batch.conditioning_volume_l }]
      : []),
  ];
  return fields.map(({ name, label, value }) => (
    <label key={name} className="flex flex-col gap-3 font-semibold">
      <span>{label} (<UnitSymbol kind="volume" />)</span>
      <UnitInput
        kind="volume"
        name={name}
        defaultValue={value == null ? "" : String(value)}
        className="rounded border border-white/20 bg-black/40 p-3 font-normal"
      />
    </label>
  ));
}
