"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import BatchTastings from "@/app/components/BatchTastings";
import { useTranslation } from "@/lib/i18n/useTranslation";

/** Adds a tasting note to the batch in a keg, without leaving the Taproom. */
export default function TastingDialog({
  batchId,
  beer,
  onClose,
}: {
  batchId: string;
  beer: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.querySelector("textarea")?.focus({ preventScroll: true });
    function handleKeyDown(event: KeyboardEvent) {
      // Escape doesn't throw away a note that is being written.
      if (event.key === "Escape" && !dialogRef.current?.querySelector("textarea")?.value) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tasting-dialog-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-zinc-950/95 p-5 text-white shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <h2 id="tasting-dialog-title" className="mb-4 break-words text-xl font-bold text-green-300">{beer}</h2>
        <BatchTastings batchId={batchId} startOpen />
        <button
          type="button"
          onClick={onClose}
          className="mt-5 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
        >
          {t("Close")}
        </button>
      </div>
    </div>,
    document.body
  );
}
