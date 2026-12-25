"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { UnitInput, UnitSymbol } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { DEFAULT_ATTENUATION, DEFAULT_EFFICIENCY } from "@/lib/brewing/gravityEstimate";
import { useUsualEfficiency } from "@/lib/brewing/useUsualEfficiency";
import { MAX_PROCESS_STEPS, PROCESS_LIMITS, readBrewProcess } from "@/lib/recipes/brewProcess";

const INPUT = "w-full min-w-0 rounded border border-white/20 bg-black/40 p-3";
const BUTTON = "rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm hover:bg-white/20";
const text = (value: number | null) => value?.toString() ?? "";

function Field({ label, children }: { label: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
      {children(id)}
    </div>
  );
}

function NumberInput({ limits: [min, max], onChange, ...props }: {
  id?: string;
  value: string;
  limits: readonly [number, number];
  step?: string;
  placeholder?: string;
  "aria-label"?: string;
  onChange: (value: string) => void;
}) {
  return <input type="number" min={min} max={max} step="any" {...props} onChange={(event) => onChange(event.target.value)} className={INPUT} />;
}

/** Mash, fermentation and carbonation of an all-grain beer. Everything is optional. */
export default function BrewProcessFields({ value, onChange }: {
  value?: unknown;
  /** Gets what the gravity estimate needs. Must be the same function every time, such as a state setter. */
  onChange?: (process: { efficiency: string; attenuation: string }) => void;
}) {
  const { t } = useTranslation();
  const nextId = useRef(1);
  const [saved] = useState(() => readBrewProcess(value));
  const [mashSteps, setMashSteps] = useState(() => saved.mash_steps.length
    ? saved.mash_steps.map((step) => ({ id: nextId.current++, name: step.name, temperature: text(step.temperature), minutes: text(step.minutes) }))
    : [{ id: 0, name: "", temperature: "", minutes: "" }]);
  const [fermentationSteps, setFermentationSteps] = useState(() => saved.fermentation_steps.length
    ? saved.fermentation_steps.map((step) => ({ id: nextId.current++, temperature: text(step.temperature), days: text(step.days) }))
    : [{ id: 0, temperature: "", days: "" }]);
  const [fields, setFields] = useState({
    mash_water: text(saved.mash_water),
    mash_ph: text(saved.mash_ph),
    sparge_water: text(saved.sparge_water),
    sparge_temperature: text(saved.sparge_temperature),
    efficiency: text(saved.efficiency),
    attenuation: text(saved.attenuation),
    carbonation: text(saved.carbonation),
  });
  const { efficiency, attenuation } = fields;
  useEffect(() => onChange?.({ efficiency, attenuation }), [onChange, efficiency, attenuation]);
  const usual = useUsualEfficiency(Boolean(onChange));
  const setField = (name: keyof typeof fields) => (next: string) => setFields((current) => ({ ...current, [name]: next }));
  const changeMash = (id: number, changes: Partial<(typeof mashSteps)[number]>) =>
    setMashSteps((current) => current.map((step) => (step.id === id ? { ...step, ...changes } : step)));
  const changeFermentation = (id: number, changes: Partial<(typeof fermentationSteps)[number]>) =>
    setFermentationSteps((current) => current.map((step) => (step.id === id ? { ...step, ...changes } : step)));
  const removeButton = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} aria-label={`${t("Remove")} ${label}`} className={`${BUTTON} min-h-[3.125rem] px-4`}>×</button>
  );

  return (
    <>
      <fieldset className="min-w-0 space-y-4 rounded-lg border border-white/15 bg-white/[0.04] p-4">
        <legend className="px-1 font-semibold">{t("Mash")}</legend>
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t("Mash temperatures")}</p>
          {mashSteps.map((step, index) => {
            const number = mashSteps.length > 1 ? ` ${index + 1}` : "";
            return (
              <div key={step.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <input aria-label={`${t("Name of the mash step")}${number}`} placeholder={t("Name, such as mash-out (optional)")} value={step.name} maxLength={80}
                  onChange={(event) => changeMash(step.id, { name: event.target.value })} className={`${INPUT} col-span-3 sm:col-span-1`} />
                <NumberInput aria-label={`${t("Mash temperature")}${number} (°C)`} placeholder="°C" limits={PROCESS_LIMITS.mashTemperature} value={step.temperature}
                  onChange={(temperature) => changeMash(step.id, { temperature })} />
                <NumberInput aria-label={`${t("Mash time")}${number} (min)`} placeholder="min" limits={PROCESS_LIMITS.mashMinutes} value={step.minutes}
                  onChange={(minutes) => changeMash(step.id, { minutes })} />
                {mashSteps.length > 1 && removeButton(step.name || `${t("Mash temperature")}${number}`, () => setMashSteps((current) => current.filter((item) => item.id !== step.id)))}
              </div>
            );
          })}
          {mashSteps.length < MAX_PROCESS_STEPS && (
            <button type="button" onClick={() => setMashSteps((current) => [...current, { id: nextId.current++, name: "", temperature: "", minutes: "" }])} className={BUTTON}>
              + {t("Add mash step")}
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={<>{t("Mash water")} (<UnitSymbol kind="volume" />)</>}>
            {(id) => <UnitInput id={id} kind="volume" min="0" value={fields.mash_water} onValueChange={setField("mash_water")} className={INPUT} />}
          </Field>
          <Field label={t("Mash pH")}>
            {(id) => <NumberInput id={id} limits={PROCESS_LIMITS.ph} placeholder="5.3" value={fields.mash_ph} onChange={setField("mash_ph")} />}
          </Field>
          <Field label={<>{t("Sparge water")} (<UnitSymbol kind="volume" />)</>}>
            {(id) => <UnitInput id={id} kind="volume" min="0" value={fields.sparge_water} onValueChange={setField("sparge_water")} className={INPUT} />}
          </Field>
          <Field label={`${t("Sparge temperature")} (°C)`}>
            {(id) => <NumberInput id={id} limits={PROCESS_LIMITS.spargeTemperature} placeholder="76" value={fields.sparge_temperature} onChange={setField("sparge_temperature")} />}
          </Field>
          <div>
            <Field label={`${t("Brewhouse efficiency")} (%)`}>
              {(id) => <NumberInput id={id} limits={PROCESS_LIMITS.efficiency} placeholder={String(DEFAULT_EFFICIENCY)} value={efficiency} onChange={setField("efficiency")} />}
            </Field>
            {usual && Number(efficiency) !== usual.percent && (
              <p className="mt-1.5 text-sm text-white/60">
                {t("Your last {count} brews averaged {percent}%.").replace("{count}", String(usual.batches)).replace("{percent}", String(usual.percent))}{" "}
                <button type="button" onClick={() => setField("efficiency")(String(usual.percent))} className="font-semibold text-green-300 underline underline-offset-4">
                  {t("Use {percent}%").replace("{percent}", String(usual.percent))}
                </button>
              </p>
            )}
          </div>
        </div>
      </fieldset>

      <fieldset className="min-w-0 space-y-4 rounded-lg border border-white/15 bg-white/[0.04] p-4">
        <legend className="px-1 font-semibold">{t("Fermentation")}</legend>
        <div className="space-y-2">
          <p className="text-sm font-semibold">{t("Fermentation temperatures")}</p>
          {fermentationSteps.map((step, index) => {
            const number = fermentationSteps.length > 1 ? ` ${index + 1}` : "";
            return (
              <div key={step.id} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <NumberInput aria-label={`${t("Fermentation temperature")}${number} (°C)`} placeholder="°C" limits={PROCESS_LIMITS.fermentationTemperature} value={step.temperature}
                  onChange={(temperature) => changeFermentation(step.id, { temperature })} />
                <NumberInput aria-label={`${t("Number of days")}${number}`} placeholder={t("Days")} limits={PROCESS_LIMITS.days} value={step.days}
                  onChange={(days) => changeFermentation(step.id, { days })} />
                {fermentationSteps.length > 1 && removeButton(`${t("Fermentation temperature")}${number}`, () => setFermentationSteps((current) => current.filter((item) => item.id !== step.id)))}
              </div>
            );
          })}
          {fermentationSteps.length < MAX_PROCESS_STEPS && (
            <button type="button" onClick={() => setFermentationSteps((current) => [...current, { id: nextId.current++, temperature: "", days: "" }])} className={BUTTON}>
              + {t("Add temperature")}
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`${t("Attenuation")} (%)`}>
            {(id) => <NumberInput id={id} limits={PROCESS_LIMITS.attenuation} placeholder={String(DEFAULT_ATTENUATION)} value={attenuation} onChange={setField("attenuation")} />}
          </Field>
          <Field label={t("Carbonation (volumes of CO₂)")}>
            {(id) => <NumberInput id={id} limits={PROCESS_LIMITS.carbonation} placeholder="2.4" value={fields.carbonation} onChange={setField("carbonation")} />}
          </Field>
        </div>
        <p className="text-sm text-white/60">{t("Attenuation is how much of the sugar the yeast ferments. It is on the yeast's data sheet and is used to estimate the final gravity.")}</p>
      </fieldset>
      <input type="hidden" name="brew_process_json" value={JSON.stringify({ ...fields, mash_steps: mashSteps, fermentation_steps: fermentationSteps })} />
    </>
  );
}
