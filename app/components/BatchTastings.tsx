"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import DatePickerInput from "@/app/components/DatePickerInput";
import PublicMentionText from "@/app/components/PublicMentionText";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { UnitAwareText } from "@/app/components/Units";
import { FINISH_NOTE_ID, MAX_TASTING_LENGTH } from "@/lib/brewing/tastings";
import { translateBatchError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Tasting = { id: string; tasted_at: string; notes: string; created_at: string };
type Form = { id: string | null; tastedAt: string; notes: string };
type Result = {
  tastings?: Tasting[];
  tasting?: Tasting;
  finishNote?: string | null;
  finishedDate?: string | null;
  error?: string;
};

const FIELD = "rounded-lg border border-white/20 bg-black/40 p-3 text-white";
const PRIMARY = "rounded-lg border border-green-500 bg-green-700 px-4 py-2.5 text-sm font-semibold hover:bg-green-600 disabled:opacity-60";
const SECONDARY = "rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold hover:bg-white/10 disabled:opacity-60";
const TEXT_BUTTON = "min-h-9 text-sm font-semibold underline underline-offset-4 disabled:opacity-60";

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function newForm(): Form {
  return { id: null, tastedAt: dateKey(new Date()), notes: "" };
}

function newestFirst(a: Tasting, b: Tasting) {
  return b.tasted_at.localeCompare(a.tasted_at) || b.created_at.localeCompare(a.created_at);
}

/** Every tasting note of one of the user's own batches, with the form to add and change them. */
export default function BatchTastings({
  batchId,
  startOpen = false,
  headingId,
}: {
  batchId: string;
  /** Shows the empty form right away. */
  startOpen?: boolean;
  headingId?: string;
}) {
  const { t, locale } = useTranslation();
  const formId = useId();
  const [tastings, setTastings] = useState<Tasting[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState<Form | null>(startOpen ? newForm : null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/batches/${encodeURIComponent(batchId)}/tastings`;

  useEffect(() => {
    let active = true;
    fetch(url, { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        const result: Result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!active) return;
        const finished = result.finishedDate ? new Date(result.finishedDate) : new Date();
        setTastings([
          ...(result.tastings ?? []),
          ...(result.finishNote
            ? [{ id: FINISH_NOTE_ID, tasted_at: dateKey(finished), notes: result.finishNote, created_at: finished.toISOString() }]
            : []),
        ].sort(newestFirst));
        setLoaded(true);
      })
      .catch((loadError: unknown) => {
        console.error("Could not load tasting notes", loadError);
        if (active) setError("Could not load tasting notes.");
      });
    return () => { active = false; };
  }, [url]);

  /** Returns what the server answered, or null after showing what went wrong. */
  async function send(method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>, fallback: string) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result: Result = await response.json().catch(() => ({}));
      if (response.ok) return result;
      setError(result.error || fallback);
    } catch (sendError) {
      console.error(fallback, sendError);
      setError(fallback);
    } finally {
      setSaving(false);
    }
    return null;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    const result = await send(form.id ? "PATCH" : "POST", { ...form }, "Could not save tasting notes.");
    if (!result) return;
    setTastings((current) => {
      if (form.id === FINISH_NOTE_ID) {
        return current.map((item) => item.id === FINISH_NOTE_ID ? { ...item, notes: result.finishNote ?? item.notes } : item);
      }
      const saved = result.tasting;
      return saved ? [...current.filter((item) => item.id !== saved.id), saved].sort(newestFirst) : current;
    });
    setForm(null);
  }

  async function remove() {
    const id = deleting;
    const result = await send("DELETE", { id }, "Could not delete the tasting note.");
    if (result) {
      setTastings((current) => current.filter((item) => item.id !== id));
      setForm((current) => (current?.id === id ? null : current));
    }
    setDeleting(null);
    return Boolean(result);
  }

  const editingFinishNote = form?.id === FINISH_NOTE_ID;
  const formFields = form && (
    <form onSubmit={save} className="grid gap-3 rounded-lg border border-white/10 bg-black/20 p-4">
      {!editingFinishNote && (
        <label className="flex flex-col gap-2 text-sm sm:max-w-xs">
          {t("Tasting date")}
          <DatePickerInput
            type="date"
            max={dateKey(new Date())}
            required
            value={form.tastedAt}
            onValueChange={(tastedAt: string) => setForm({ ...form, tastedAt })}
            className={`${FIELD} w-full`}
          />
        </label>
      )}
      <div className="flex flex-col gap-2 text-sm">
        <label htmlFor={formId}>{t("Tasting note")}</label>
        {editingFinishNote ? (
          <PublicMentionTextarea
            id={formId}
            required
            rows={5}
            value={form.notes}
            onChange={(notes) => setForm({ ...form, notes })}
            className={`${FIELD} w-full resize-y`}
          />
        ) : (
          <textarea
            id={formId}
            required
            maxLength={MAX_TASTING_LENGTH}
            rows={5}
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
            className={`${FIELD} w-full resize-y`}
            placeholder={t("How does it look, smell and taste? Has anything changed since last time?")}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={saving || !form.notes.trim()} className={PRIMARY}>
          {saving ? t("Saving…") : t("Save tasting note")}
        </button>
        <button type="button" disabled={saving} onClick={() => { setForm(null); setError(""); }} className={SECONDARY}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );

  return (
    <section aria-label={headingId ? undefined : t("Tasting notes")} aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={headingId} className="font-semibold text-green-300">{t("Tasting notes")}</h3>
        {!form && (
          <button type="button" onClick={() => { setForm(newForm()); setError(""); }} className={SECONDARY}>
            {t("Add tasting note")}
          </button>
        )}
      </div>
      {form && !form.id && formFields}
      {error && <p role="alert" className="text-sm text-amber-200">{translateBatchError(error, t)}</p>}
      {!loaded ? (
        !error && <p role="status" className="text-sm text-white/60">{t("Loading tasting notes…")}</p>
      ) : tastings.length ? (
        <ol className="space-y-3">
          {tastings.map((tasting) => (
            <li key={tasting.id}>
              {form?.id === tasting.id ? formFields : (
                <div className="rounded-lg border border-white/10 bg-black/20 p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <p className="text-sm font-semibold text-green-200">
                      <time dateTime={tasting.tasted_at}>
                        {new Date(`${tasting.tasted_at}T00:00:00`).toLocaleDateString(locale)}
                      </time>
                      {tasting.id === FINISH_NOTE_ID && (
                        <span className="font-normal text-white/55"> · {t("Written when finishing the batch")}</span>
                      )}
                    </p>
                    <div className="flex gap-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => { setForm({ id: tasting.id, tastedAt: tasting.tasted_at, notes: tasting.notes }); setError(""); }}
                        className={`${TEXT_BUTTON} text-green-200`}
                      >
                        {t("Edit")}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setDeleting(tasting.id)}
                        className={`${TEXT_BUTTON} text-white/60 hover:text-red-300`}
                      >
                        {t("Delete")}
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-white/80">
                    {tasting.id === FINISH_NOTE_ID
                      ? <PublicMentionText text={tasting.notes} unitAware />
                      : <UnitAwareText text={tasting.notes} />}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ol>
      ) : (
        !form && <p className="text-sm text-white/55">{t("No tasting notes yet.")}</p>
      )}
      <p className="text-xs text-white/50">
        {t("Only you can see these notes. The one written when finishing the batch is public if you share it with the batch result.")}
      </p>
      <ConfirmDialog
        open={deleting !== null}
        title={t("Delete this tasting note?")}
        message={t("The note is deleted for good.")}
        confirmLabel={t("Delete")}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}
