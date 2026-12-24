"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { useTranslation } from "@/lib/i18n/useTranslation";
import type { TaproomSettings } from "@/lib/taproom/server";

export default function TapListDialog({
  settings,
  onSave,
  onClose,
}: {
  settings: TaproomSettings;
  /** Saves the changes and returns an error to show, or an empty string. */
  onSave: (changes: Record<string, unknown>) => Promise<string>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(settings.tapListName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirmNewLink, setConfirmNewLink] = useState(false);
  const [qr, setQr] = useState("");
  const link =
    settings.tapListEnabled && settings.tapListToken
      ? new URL(`/taplist/${settings.tapListToken}`, window.location.origin).toString()
      : "";

  useEffect(() => {
    setCopied(false);
    setQr("");
    if (!link) return;
    let active = true;
    QRCode.toDataURL(link, { width: 600, margin: 2 })
      .then((image) => { if (active) setQr(image); })
      .catch((qrError) => console.error("Could not create the tap list QR code", qrError));
    return () => { active = false; };
  }, [link]);

  useEffect(() => {
    if (confirmNewLink) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, confirmNewLink, onClose]);

  async function save(changes: Record<string, unknown>) {
    setBusy(true);
    setError(await onSave(changes));
    setBusy(false);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch (copyError) {
      console.error("Could not copy the tap list link", copyError);
      setError(t("Could not copy the link. Select it and copy it yourself."));
    }
  }

  const button =
    "rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-50";
  const checkbox = "mt-0.5 h-5 w-5 shrink-0 accent-green-500";

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tap-list-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-white/10 bg-zinc-950/95 p-5 text-white shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <h2 id="tap-list-title" className="text-xl font-bold text-green-300">{t("Tap list")}</h2>
        <p className="mt-1 text-sm text-white/70">
          {t("A page that shows what you have on tap. Open it on a tablet by the taps, or let guests scan the code.")}
        </p>

        <label className="mt-5 flex items-start gap-3">
          <input
            type="checkbox"
            autoFocus
            checked={settings.tapListEnabled}
            disabled={busy}
            onChange={(event) => void save({ tap_list_enabled: event.target.checked })}
            className={checkbox}
          />
          <span>
            <span className="block font-semibold">{t("Share my tap list")}</span>
            <span className="block text-sm text-white/60">
              {t("Anyone with the link can see the beers on tap, with style, ABV, label and how much is left.")}
            </span>
          </span>
        </label>

        {link && (
          <>
            <form
              className="mt-5"
              onSubmit={(event) => {
                event.preventDefault();
                void save({ tap_list_name: name });
              }}
            >
              <label htmlFor="tap-list-name" className="text-sm font-semibold">{t("Title on the page (optional)")}</label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="tap-list-name"
                  maxLength={60}
                  value={name}
                  placeholder={t("On tap")}
                  onChange={(event) => setName(event.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm placeholder:text-white/30 focus:border-green-400/70 focus:outline-none"
                />
                <button type="submit" disabled={busy || name.trim() === settings.tapListName} className={button}>
                  {t("Save")}
                </button>
              </div>
            </form>

            <label className="mt-5 flex items-start gap-3">
              <input
                type="checkbox"
                checked={settings.guestsCanPour}
                disabled={busy}
                onChange={(event) => void save({ guests_can_pour: event.target.checked })}
                className={checkbox}
              />
              <span>
                <span className="block font-semibold">{t("Let guests log their own glass")}</span>
                <span className="block text-sm text-white/60">
                  {t("Guests choose their glass size, and it is taken off the keg. You can undo any glass for a day.")}
                </span>
              </span>
            </label>

            <div className="mt-5 flex flex-col items-center gap-4 rounded-xl border border-white/10 bg-white/5 p-4 sm:flex-row sm:items-start">
              {qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt={t("QR code for the tap list")} className="h-32 w-32 shrink-0 rounded-lg" />
              )}
              <div className="w-full min-w-0">
                <input
                  readOnly
                  aria-label={t("Tap list link")}
                  value={link}
                  onFocus={(event) => event.target.select()}
                  className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white/80"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void copyLink()} className={button}>
                    {copied ? t("Copied") : t("Copy link")}
                  </button>
                  <a href={link} target="_blank" rel="noreferrer" className={button}>{t("Open")}</a>
                  {qr && <a href={qr} download="batchlogg-tap-list.png" className={button}>{t("Save QR code")}</a>}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmNewLink(true)}
                  className="mt-3 text-sm text-white/60 underline underline-offset-2 hover:text-white"
                >
                  {t("Make a new link")}
                </button>
              </div>
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-900/30 px-3 py-2 text-sm text-red-200">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end">
          <button type="button" disabled={busy} onClick={onClose} className={button}>{t("Close")}</button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmNewLink}
        title={t("Make a new link?")}
        message={t("The old link and QR code will stop working.")}
        confirmLabel={t("Make a new link")}
        onConfirm={async () => {
          setConfirmNewLink(false);
          await save({ new_link: true });
          return true;
        }}
        onCancel={() => setConfirmNewLink(false)}
      />
    </div>,
    document.body
  );
}
