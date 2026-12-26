"use client";

import dynamic from "next/dynamic";
import { type FormEvent, useState } from "react";
import { addNote } from "@/app/actions/addNote";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import { useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { phNote, phReadings, readVegetableProcess, SAFE_PH, VEGETABLE_LIMITS } from "@/lib/recipes/vegetables";

const PhChart = dynamic(() => import("./PhChart"), { ssr: false });
const INPUT = "mt-1 w-full rounded border border-white/20 bg-black/40 p-3 text-base text-white";

/** The pH of a vegetable batch. Every reading is saved as a batch note, and is deleted there. */
export default function PhLog({ batch, karId, notes, onSaved }: {
  batch: { id: string | number; startdato: string; brew_process?: unknown };
  karId: string;
  notes: { id: string; note?: string | null; created_at: string }[];
  onSaved: () => Promise<void>;
}) {
  const { t, locale } = useTranslation();
  const { system } = useUnits();
  const [open, setOpen] = useState(true);
  const [ph, setPh] = useState("");
  const [degrees, setDegrees] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const readings = phReadings(notes);
  const latest = readings.at(-1);
  const target = readVegetableProcess(batch.brew_process).target_ph;
  const imperial = system === "imperial";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const celsius = degrees === "" ? null : imperial ? ((Number(degrees) - 32) * 5) / 9 : Number(degrees);
    setSaving(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("batch_id", String(batch.id));
      form.set("kar_id", karId);
      form.set("note", phNote(Number(ph), celsius === null ? null : Math.round(celsius * 10) / 10, comment));
      await addNote(form);
      setPh("");
      setDegrees("");
      setComment("");
      setMessage({ text: t("pH reading saved."), error: false });
    } catch (error) {
      console.error("Could not save pH reading", error);
      setMessage({ text: t("Could not save this reading. Please try again."), error: true });
      setSaving(false);
      return;
    }
    // A failed refresh is shown with the notes.
    await onSaved().catch(() => {});
    setSaving(false);
  }

  return (
    <section id="ph-log" className="mb-6 mt-6 scroll-mt-6 rounded-lg border border-white/10 bg-white/5 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-green-300">{t("pH log")}</h2>
        <ExpandArrowButton expanded={open} label={t("pH log")} controls="ph-log-content" onClick={() => setOpen((current) => !current)} />
      </div>
      <div id="ph-log-content" hidden={!open} className="mt-4 space-y-4">
        {latest && (
          <div className={`rounded-lg border p-4 ${latest.ph < SAFE_PH ? "border-green-400/30 bg-green-400/10" : "border-amber-300/30 bg-amber-300/10"}`}>
            <p className="text-sm text-white/65">{t("Latest reading")} · {new Date(latest.time).toLocaleDateString(locale)}</p>
            <p className="mt-1 text-2xl font-bold">pH {latest.ph}</p>
            <p className="mt-1 text-sm text-white/75">
              {t(latest.ph >= SAFE_PH
                ? "It is still above the safe limit of 4.6. Let it ferment longer before tasting."
                : target !== null && latest.ph > target
                  ? "It is below the safe limit of 4.6, but has not reached your target yet."
                  : "It is below the safe limit of 4.6.")}
            </p>
          </div>
        )}
        {readings.length > 1 && <PhChart readings={readings} start={batch.startdato} target={target} />}
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-white/75">
              pH
              <input
                type="number" inputMode="decimal" step="0.01" required min={VEGETABLE_LIMITS.ph[0]} max={VEGETABLE_LIMITS.ph[1]}
                value={ph} onChange={(event) => setPh(event.target.value)} placeholder="3.8" className={INPUT}
              />
            </label>
            <label className="block text-sm text-white/75">
              {t("Temperature")} ({imperial ? "°F" : "°C"}, {t("optional")})
              <input type="number" inputMode="decimal" step="0.1" min={imperial ? 32 : 0} max={imperial ? 122 : 50} value={degrees} onChange={(event) => setDegrees(event.target.value)} className={INPUT} />
            </label>
          </div>
          <label className="block text-sm text-white/75">
            {t("Taste, smell, and texture")} ({t("optional")})
            <input maxLength={500} value={comment} onChange={(event) => setComment(event.target.value)} className={INPUT} />
          </label>
          <button disabled={saving} className="w-full rounded-lg border border-green-500 bg-green-700 px-4 py-3 font-semibold hover:bg-green-600 disabled:cursor-wait disabled:opacity-60">
            {saving ? t("Saving…") : t("Save reading")}
          </button>
          {message && <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-red-300" : "text-green-200"}`}>{message.text}</p>}
        </form>
        <p className="text-sm text-white/60">
          {t("Readings are saved with the batch notes. Throw the vegetables away if they are moldy, slimy, or smell rotten, whatever the pH is.")}
        </p>
      </div>
    </section>
  );
}
