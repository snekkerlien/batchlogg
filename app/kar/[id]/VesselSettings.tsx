"use client";

import { useState } from "react";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import VisibilitySwitch from "@/app/components/VisibilitySwitch";
import { useTranslation } from "@/lib/i18n/useTranslation";
import VesselContributors from "./VesselContributors";

const ROW = "flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4";

/** What the owner can set for a vessel, at the bottom of its page. */
export default function VesselSettings({
  vesselId,
  canShare,
  isPublic,
  visibilityError,
  onToggleVisibility,
  onShowQr,
  onSharingChange,
}: {
  vesselId: string;
  canShare: boolean;
  isPublic: boolean;
  visibilityError: string;
  onToggleVisibility: () => void;
  onShowQr: () => void;
  onSharingChange: (shared: boolean) => void;
}) {
  const { t } = useTranslation();
  const [sharingOpen, setSharingOpen] = useState(false);
  return (
    <section id="vessel-settings" tabIndex={-1} aria-labelledby="vessel-settings-title" className="scroll-mt-6 outline-none rounded-2xl border border-white/10 bg-white/5 px-5 py-4">
      <h2 id="vessel-settings-title" className="text-lg font-semibold text-green-300">{t("Vessel settings")}</h2>
      <div className="mt-2 divide-y divide-white/10">
        {canShare && (
          <div className="py-4">
            <div className="flex items-center justify-between gap-6">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t("Share vessel with friends")}</p>
                <p className="mt-0.5 text-sm text-white/60">{t("Friends can follow and help with the batch until it ends.")}</p>
              </div>
              <ExpandArrowButton
                expanded={sharingOpen}
                label={t("Vessel sharing")}
                controls="vessel-sharing-content"
                onClick={() => setSharingOpen((open) => !open)}
              />
            </div>
            {sharingOpen && (
              <div id="vessel-sharing-content" className="mt-4">
                <VesselContributors karId={vesselId} onSharingChange={onSharingChange} />
              </div>
            )}
          </div>
        )}
        <div className={ROW}>
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-semibold">{t("Vessel visibility")}</p>
            <p className="mt-0.5 text-sm text-white/60">{t("Choose whether this vessel is shown on your public profile.")}</p>
          </div>
          <VisibilitySwitch
            checked={isPublic}
            onChange={onToggleVisibility}
            publicText={t("Visible")}
            privateText={t("Hidden")}
            ariaLabel={t("Vessel visibility")}
          />
          {visibilityError && (
            <p role="alert" className="w-full text-sm text-amber-200">{visibilityError}</p>
          )}
        </div>
        <div className={ROW}>
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-semibold">{t("QR code")}</p>
            <p className="mt-0.5 text-sm text-white/60">{t("Put it on the vessel and scan it to open this page.")}</p>
          </div>
          <button type="button" onClick={onShowQr} className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold transition hover:bg-white/20">
            {t("Generate QR code")}
          </button>
        </div>
      </div>
    </section>
  );
}
