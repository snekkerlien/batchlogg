"use client";

import { useEffect, useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { useTranslation } from "@/lib/i18n/useTranslation";

// A temperature logged without gravity. The device is null when it was entered by hand.
export type BatchTemperature = {
  id: string;
  device: string | null;
  temperatureC: number;
  at: string;
};

type Deletion = { id: string } | { device: string };

export type BatchTemperatureLog = ReturnType<typeof useBatchTemperatures>;

// Loads the temperatures again when refreshKey changes. Does nothing without a batch.
export function useBatchTemperatures(batchId: string | null, refreshKey: string) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<{ batchId: string; rows: BatchTemperature[] } | null>(null);
  const [pending, setPending] = useState<Deletion | null>(null);
  const [error, setError] = useState("");
  const rows = loaded && loaded.batchId === batchId ? loaded.rows : [];
  const url = `/api/batches/${encodeURIComponent(batchId ?? "")}/temperatures`;

  useEffect(() => {
    if (!batchId) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok || !Array.isArray(body.temperatures)) throw new Error(body.error);
        if (controller.signal.aborted) return;
        setLoaded({ batchId, rows: body.temperatures });
        setError("");
      })
      .catch((loadError) => {
        if (controller.signal.aborted) return;
        console.error("Could not load the temperature history", loadError);
        setError(t("Could not load the temperature history"));
      });
    return () => controller.abort();
  }, [batchId, refreshKey, url, t]);

  async function confirmDeletion() {
    if (!pending) return false;
    try {
      const response = await fetch(url, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending),
      });
      if (!response.ok) throw new Error(`Status ${response.status}`);
      setLoaded((current) =>
        current && {
          ...current,
          rows: current.rows.filter((row) =>
            "id" in pending ? row.id !== pending.id : row.device !== pending.device
          ),
        }
      );
    } catch (deleteError) {
      console.error("Could not delete the temperature", deleteError);
      setError(t("Could not delete the temperature. Please try again."));
    }
    return true;
  }

  function requestDeletion(deletion: Deletion) {
    setError("");
    setPending(deletion);
  }

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title={t("Delete temperature")}
      message={
        pending && "device" in pending
          ? t("Delete all temperatures from {device} on this batch? This action cannot be undone.").replace(
              "{device}",
              () => pending.device
            )
          : t("Are you sure you want to delete this temperature? This action cannot be undone.")
      }
      confirmLabel={t("Delete")}
      cancelLabel={t("Cancel")}
      pendingLabel={t("Deleting…")}
      onConfirm={confirmDeletion}
      onCancel={() => setPending(null)}
    />
  );

  return { rows, requestDeletion, error, dialog };
}
