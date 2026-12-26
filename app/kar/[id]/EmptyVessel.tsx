"use client";

import Link from "next/link";
import { useTranslation } from "@/lib/i18n/useTranslation";
import ReservedVessel from "./ReservedVessel";
import VesselHero from "./VesselHero";

export default function EmptyVessel({
  vesselId,
  title,
  isOwner,
  onStart,
}: {
  vesselId: string;
  title: string;
  isOwner: boolean;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  const button =
    "inline-flex min-h-11 w-full items-center justify-center rounded-lg border px-5 py-2.5 text-center font-semibold transition min-[480px]:w-auto";
  return (
    <>
      <VesselHero
        status={t("Empty")}
        title={title}
        description={isOwner ? t("Clean, empty and ready for your next brew.") : t("Only the owner can start a batch in this vessel.")}
      >
        {isOwner && (
          <>
            <button type="button" onClick={onStart} className={`${button} border-green-500 bg-green-700 hover:bg-green-600`}>
              {t("Register batch")}
            </button>
            <Link
              href={`/my-recipes?vessel=${encodeURIComponent(vesselId)}`}
              className={`${button} border-white/20 bg-white/10 hover:bg-white/20`}
            >
              {t("Start from a saved recipe")}
            </Link>
          </>
        )}
      </VesselHero>
      <ReservedVessel vesselId={vesselId} />
    </>
  );
}
