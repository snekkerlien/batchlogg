"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { fermentationDay } from "@/lib/brewcam/pictures";
import { TIMELAPSE_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Camera = { id: string; name: string; pictures: { url: string; takenAt: string }[] };
type Timelapse = { startDate: string | null; cameras: Camera[]; canDelete: boolean };

const PICTURE_MS = 1000 / 12;
const PRELOAD_COUNT = 36;

export function PlayIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
      <path d="M6 3.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2a.8.8 0 0 0-1.2.7Z" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
      <path d="M5 3.5h3.5v13H5zM11.5 3.5H15v13h-3.5z" />
    </svg>
  );
}

export default function TimelapsePlayer({
  batchId,
  batchName,
  onClose,
  onDeleted,
}: {
  batchId: string;
  batchName: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t, language } = useTranslation();
  const [timelapse, setTimelapse] = useState<Timelapse | null>(null);
  const [cameraId, setCameraId] = useState("");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const translateRef = useRef(t);
  // Pictures by link: false while loading, true when they can be shown (or never will be).
  const readyRef = useRef(new Map<string, boolean>());

  const camera = timelapse?.cameras.find(({ id }) => id === cameraId) ?? timelapse?.cameras[0];
  const pictures = camera?.pictures;
  const picture = pictures?.[index];

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`/api/brewcam/timelapses/${encodeURIComponent(batchId)}`, { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Could not load the timelapse");
        if (active) setTimelapse(body);
      } catch (loadError) {
        const message = loadError instanceof Error ? loadError.message : "";
        if (active) {
          setError(translateApiError(
            message in TIMELAPSE_ERROR_KEYS ? message : "Could not load the timelapse",
            translateRef.current,
            TIMELAPSE_ERROR_KEYS
          ));
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [batchId]);

  useEffect(() => {
    if (confirmDelete) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmDelete, onClose]);

  // Only the pictures that come next are fetched, so opening a long timelapse does not load all of it.
  useEffect(() => {
    const ready = readyRef.current;
    for (const { url } of pictures?.slice(index, index + PRELOAD_COUNT) ?? []) {
      if (ready.has(url)) continue;
      ready.set(url, false);
      const image = new Image();
      image.onload = image.onerror = () => ready.set(url, true);
      image.src = url;
    }
  }, [index, pictures]);

  // Waits for the next picture on a slow connection instead of skipping it.
  useEffect(() => {
    if (!playing || !pictures) return;
    if (index >= pictures.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      if (!readyRef.current.get(pictures[index + 1].url)) return;
      window.clearInterval(timer);
      setIndex(index + 1);
    }, PICTURE_MS);
    return () => window.clearInterval(timer);
  }, [index, pictures, playing]);

  function togglePlay() {
    if (!playing && pictures && index >= pictures.length - 1) setIndex(0);
    setPlaying(!playing);
  }

  async function deleteTimelapse() {
    setError("");
    try {
      const response = await fetch(`/api/brewcam/timelapses/${encodeURIComponent(batchId)}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not delete the timelapse");
      onDeleted();
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "";
      setError(translateApiError(
        message in TIMELAPSE_ERROR_KEYS ? message : "Could not delete the timelapse",
        t,
        TIMELAPSE_ERROR_KEYS
      ));
    }
    return true;
  }

  const day = picture ? fermentationDay(timelapse?.startDate ?? null, picture.takenAt) : null;
  const taken = picture
    ? new Date(picture.takenAt).toLocaleString(language === "nb" ? "nb-NO" : "en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "";
  const caption = day ? `${t("Day {day}").replace("{day}", String(day))} · ${taken}` : taken;
  const button =
    "rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold transition hover:bg-white/20";

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="timelapse-title"
        className="max-h-[96vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border border-white/10 bg-zinc-950/95 p-4 text-white shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="timelapse-title" className="text-xl font-bold text-green-300">{t("Timelapse")}</h2>
            <p className="truncate text-sm text-white/70">{batchName}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} className={button}>{t("Close")}</button>
        </div>

        {error && <p role="alert" className="mt-4 text-sm text-amber-200">{error}</p>}
        {!timelapse && !error && <p role="status" className="mt-4 text-sm text-white/70">{t("Loading timelapse…")}</p>}
        {timelapse && !picture && (
          <p className="mt-4 text-sm text-white/70">{t("There are no pictures in this timelapse yet.")}</p>
        )}

        {timelapse && timelapse.cameras.length > 1 && (
          <div role="group" aria-label={t("Camera")} className="mt-4 flex flex-wrap gap-2">
            {timelapse.cameras.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === camera?.id}
                onClick={() => {
                  setCameraId(id);
                  setIndex(0);
                  setPlaying(false);
                }}
                className={`max-w-full truncate rounded-lg border px-3 py-1.5 text-sm ${
                  id === camera?.id
                    ? "border-green-400/60 bg-green-400/15 text-white"
                    : "border-white/15 text-white/70 hover:bg-white/10"
                }`}
              >
                {name}
              </button>
            ))}
          </div>
        )}

        {pictures && picture && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={picture.url}
              alt={t("The batch on {date}").replace("{date}", () => taken)}
              className="mt-4 aspect-video w-full rounded-xl bg-black object-contain"
            />
            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={togglePlay}
                disabled={pictures.length < 2}
                aria-label={playing ? t("Pause") : t("Play")}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/25 bg-green-700 transition hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <input
                type="range"
                min={0}
                max={pictures.length - 1}
                value={index}
                disabled={pictures.length < 2}
                aria-label={t("Picture")}
                aria-valuetext={caption}
                onChange={(event) => {
                  setPlaying(false);
                  setIndex(Number(event.target.value));
                }}
                className="min-w-0 flex-1 accent-white"
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p className="font-semibold tabular-nums">{caption}</p>
              <p className="tabular-nums text-white/60">
                {t("Picture {number} of {count}")
                  .replace("{number}", String(index + 1))
                  .replace("{count}", String(pictures.length))}
              </p>
            </div>
          </>
        )}

        {timelapse?.canDelete && picture && (
          <div className="mt-5 border-t border-white/10 pt-4 text-right">
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setConfirmDelete(true);
              }}
              className="text-sm text-white/60 underline underline-offset-4 hover:text-white"
            >
              {t("Delete timelapse")}
            </button>
          </div>
        )}
        <ConfirmDialog
          open={confirmDelete}
          title={t("Delete timelapse")}
          message={t("All pictures in this timelapse will be deleted. The batch is kept. This cannot be undone.")}
          confirmLabel={t("Delete")}
          onConfirm={deleteTimelapse}
          onCancel={() => setConfirmDelete(false)}
        />
      </div>
    </div>,
    document.body
  );
}
