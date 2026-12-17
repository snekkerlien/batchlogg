"use client";

import Image from "next/image";
import { FormEvent, useEffect, useRef, useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { useTranslation } from "@/lib/i18n/useTranslation";

type LabelDesign = {
  fileName: string;
  contentType: string;
  createdAt: string;
  url: string;
};

export default function LabelDesignUpload({
  entity,
  entityId,
}: {
  entity: "batch" | "recipe";
  entityId: string;
}) {
  const { t } = useTranslation();
  const endpoint = `/api/${entity === "batch" ? "batches" : "recipes"}/${encodeURIComponent(entityId)}/label-design`;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState<LabelDesign | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadLabel() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          credentials: "include",
        });
        const result: { label?: LabelDesign | null; error?: string } = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load label design");
        if (active) setLabel(result.label ?? null);
      } catch (loadError) {
        console.error(`Could not load ${entity} label design`, loadError);
        if (active) {
          setError(loadError instanceof Error ? loadError.message : t("Could not load label design"));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadLabel();
    return () => {
      active = false;
    };
  }, [endpoint, entity, t]);

  async function uploadLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setError(t("Choose a label design file"));
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const result: { label?: LabelDesign; warning?: string; error?: string } = await response.json();
      if (!response.ok || !result.label) {
        throw new Error(result.error || "Could not upload label design");
      }
      setLabel(result.label);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setStatus(result.warning ? t(result.warning) : t("Label design uploaded."));
    } catch (uploadError) {
      console.error(`Could not upload ${entity} label design`, uploadError);
      setError(uploadError instanceof Error ? uploadError.message : t("Could not upload label design"));
    } finally {
      setBusy(false);
    }
  }

  async function deleteLabel() {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(endpoint, {
        method: "DELETE",
        credentials: "include",
      });
      const result: { deleted?: boolean; warning?: string; error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not delete label design");
      setLabel(null);
      setConfirmDelete(false);
      setStatus(result.warning ? t(result.warning) : t("Label design removed."));
      return true;
    } catch (deleteError) {
      console.error(`Could not delete ${entity} label design`, deleteError);
      setError(deleteError instanceof Error ? deleteError.message : t("Could not delete label design"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-3 rounded-lg border border-white/10 bg-black/20 p-3">
      <h2 className="text-base font-semibold text-white/90">{t("Label design")}</h2>
      <p className="mt-1 text-sm leading-5 text-white/60">
        {t(entity === "batch"
          ? "Upload a private label design for this brew. It will be copied to the recipe if you save this batch as a recipe."
          : "Upload a private label design for this recipe. It stays attached to the recipe and can be used by the taproom dashboard later.")}
      </p>
      <p className="mt-1 text-xs text-white/45">
        {t("JPEG, PNG, WebP, or PDF, up to 10 MB.")}
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-red-200">{t(error)}</p>}
      {status && <p role="status" className="mt-3 text-sm text-emerald-200">{status}</p>}

      {loading ? (
        <p className="mt-3 text-sm text-white/55">{t("Loading label design…")}</p>
      ) : (
        <>
          {label && (
            <div className="mt-3 overflow-hidden rounded-md bg-black/15">
            <div className="flex items-center justify-between gap-3 px-3 py-1.5">
                <p className="min-w-0 truncate text-xs text-white/60" title={label.fileName}>{label.fileName}</p>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy}
                  className="shrink-0 rounded px-2 py-1 text-xs text-white/55 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("Delete label design")}
                </button>
              </div>
              {label.contentType === "application/pdf" ? (
                <a
                  href={label.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-24 flex-col items-center justify-center gap-2 bg-black/10 p-4 text-center text-xs font-medium text-white/70 underline underline-offset-4 transition-colors hover:text-white"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    className="h-6 w-6 text-white/55"
                  >
                    <path d="M7 3.75h7l4 4v12.5H7a2 2 0 0 1-2-2v-12.5a2 2 0 0 1 2-2Z" />
                    <path d="M14 3.75v4h4m-9 5h5m-5 3h7" />
                  </svg>
                  <span>{t("Open label design")}</span>
                </a>
              ) : (
                <a
                  href={label.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={t("Open label design")}
                  className="flex max-h-[32rem] justify-center overflow-hidden p-2"
                >
                  <Image
                    src={label.url}
                    alt={label.fileName}
                    width={1200}
                    height={800}
                    unoptimized
                    className="max-h-[30rem] w-auto max-w-full object-contain"
                  />
                </a>
              )}
            </div>
          )}

          <form onSubmit={uploadLabel} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="min-w-0 flex-1 text-xs text-white/60">
              <span className="mb-1 block">{t(label ? "Replace label design" : "Choose a label design file")}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                required={!label}
                className="block w-full rounded-md border border-white/10 bg-black/20 p-1.5 text-xs text-white/65 file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-white/10 file:px-2 file:py-1 file:text-xs file:text-white/80"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !file}
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4 w-4 animate-spin"
                >
                  <circle cx="10" cy="10" r="7" stroke="currentColor" strokeOpacity=".3" strokeWidth="2" />
                  <path d="M17 10a7 7 0 0 0-7-7" stroke="currentColor" strokeWidth="2" />
                </svg>
              )}
              {busy ? t("Uploading…") : t(label ? "Replace label design" : "Upload label design")}
            </button>
          </form>
        </>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={t("Delete label design?")}
        message={t(entity === "batch"
          ? "This removes the label design from this batch."
          : "This removes the label design from this recipe.")}
        confirmLabel={t("Delete label design")}
        onConfirm={deleteLabel}
        onCancel={() => setConfirmDelete(false)}
      />
    </section>
  );
}
