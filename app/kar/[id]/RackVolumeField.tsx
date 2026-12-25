"use client";

import { useState } from "react";
import { Qty, UnitInput, UnitSymbol, useUnits } from "@/app/components/Units";
import { toDisplay } from "@/lib/units";
import { useTranslation } from "@/lib/i18n/useTranslation";

// The browser does not send the form while the volume is more than there is.
export default function RackVolumeField({ name, available }: { name: string; available: number }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  const [volume, setVolume] = useState("");
  const loss = Math.round((available - Number(volume)) * 100) / 100;
  return (
    <label className="flex w-full flex-col gap-2 text-sm font-medium">
      <span>{t("Transferred volume (optional)")} (<UnitSymbol kind="volume" />)</span>
      <UnitInput
        kind="volume"
        name={name}
        value={volume}
        onValueChange={setVolume}
        min={0.001}
        max={Math.ceil(toDisplay("volume", available, system) * 1000) / 1000}
        className="w-full rounded border border-white/20 bg-black/40 p-3 text-base"
      />
      <span className="font-normal leading-5 text-white/60" aria-live="polite">
        {volume && loss > 0 && Number(volume) > 0 ? (
          <>{t("Transfer loss:")} <Qty kind="volume" value={loss} /></>
        ) : (
          <>{t("In the vessel now:")} <Qty kind="volume" value={available} />. {t("Leave empty if you didn't measure it.")}</>
        )}
      </span>
    </label>
  );
}
