"use client";

import { useEffect, useState } from "react";
import TimelapsePlayer, { PlayIcon } from "@/app/components/TimelapsePlayer";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** Opens the timelapse so far. Shows nothing until the batch has pictures. */
export default function BatchTimelapse({ batchId, batchName }: { batchId: string; batchName: string }) {
  const { t } = useTranslation();
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/brewcam/timelapses?batchId=${encodeURIComponent(batchId)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (active) setAvailable(body.batchIds.length > 0);
      })
      .catch((error) => console.error("Could not check for a timelapse", error));
    return () => { active = false; };
  }, [batchId]);

  if (!available) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/20 bg-black/50 px-4 py-2 text-sm font-semibold hover:bg-white/10"
      >
        <PlayIcon />
        {t("Watch the timelapse so far")}
      </button>
      {open && (
        <TimelapsePlayer
          batchId={batchId}
          batchName={batchName}
          onClose={() => setOpen(false)}
          onDeleted={() => setAvailable(false)}
        />
      )}
    </>
  );
}
