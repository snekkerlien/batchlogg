"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import DatePickerInput from "@/app/components/DatePickerInput";
import { UnitAwareText } from "@/app/components/Units";
import {
  DEFAULT_COLD_CRASH_DAYS,
  MAX_COLD_CRASH_DAYS,
  MAX_COLD_CRASH_TEMPERATURE,
  MIN_COLD_CRASH_TEMPERATURE,
  resolveColdCrash,
  type ColdCrashBatch,
  type ColdCrashPlan,
} from "@/lib/brewing/coldCrash";
import { translateBatchError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

export type ColdCrashChanges = { cold_crash: ColdCrashPlan | null };

type Batch = ColdCrashBatch & { id: string | number; startdato?: string | null };
type Fields = { startDate: string; days: string; temperature: string };

const fieldLabelClass = "flex min-w-0 flex-col gap-2 text-sm font-medium";
const fieldClass = "min-h-11 w-full rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-white";
// Label and value side by side on phones, stacked on wider screens.
const factClass =
  "flex flex-wrap items-baseline justify-between gap-x-3 rounded-lg border border-white/10 bg-black/20 px-4 py-3 sm:block sm:py-4";
const secondaryButtonClass =
  "min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-60";

function todayKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function initialFields(batch: Batch): Fields {
  const crash = resolveColdCrash(batch);
  return {
    startDate: crash?.startDate ?? todayKey(),
    days: String(crash?.days ?? DEFAULT_COLD_CRASH_DAYS),
    temperature: crash?.temperature == null ? "" : String(crash.temperature),
  };
}

// The plan keeps following the dry hops until the user picks another start date.
function keepsFollowing(batch: Batch, startDate: string) {
  const crash = resolveColdCrash(batch);
  return Boolean(crash?.followsDryHops && crash.startDate === startDate);
}

export function useColdCrash(batchId: string | number, onChange: (changes: ColdCrashChanges) => void) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(
    body: { plan: Omit<ColdCrashPlan, "doneDate"> | null } | { doneDate: string | null }
  ) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/batches/${encodeURIComponent(String(batchId))}/cold-crash`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        }
      );
      const result: ColdCrashChanges & { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the cold crash");
      onChange({ cold_crash: result.cold_crash });
      return true;
    } catch (saveError) {
      console.error("Could not save the cold crash", saveError);
      setError(
        translateBatchError(
          saveError instanceof Error ? saveError.message : "Could not save the cold crash",
          t
        )
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { save, saving, error };
}

function ColdCrashFields({
  batch,
  value,
  onChange,
}: {
  batch: Batch;
  value: Fields;
  onChange: (value: Fields) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={fieldLabelClass}>
        {t("Start date")}
        <DatePickerInput
          type="date"
          name="cold_crash_startdate"
          required
          min={batch.startdato?.slice(0, 10)}
          value={value.startDate}
          onValueChange={(startDate) => onChange({ ...value, startDate })}
          className={fieldClass}
        />
      </label>
      <label className={fieldLabelClass}>
        {t("Number of days")}
        <input
          type="number"
          name="cold_crash_days"
          inputMode="numeric"
          required
          min={1}
          max={MAX_COLD_CRASH_DAYS}
          step={1}
          value={value.days}
          onChange={(event) => onChange({ ...value, days: event.target.value })}
          className={fieldClass}
        />
      </label>
      <label className={fieldLabelClass}>
        {t("Temperature (°C, optional)")}
        <input
          type="number"
          name="cold_crash_temperature"
          min={MIN_COLD_CRASH_TEMPERATURE}
          max={MAX_COLD_CRASH_TEMPERATURE}
          step="any"
          value={value.temperature}
          onChange={(event) => onChange({ ...value, temperature: event.target.value })}
          className={fieldClass}
        />
      </label>
    </div>
  );
}

export function ColdCrashCheckbox({
  checked,
  disabled,
  description,
  name,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  description: string;
  name?: string;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <span className="relative h-6 w-6 shrink-0">
        <input
          type="checkbox"
          name={name}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          className="peer h-6 w-6 cursor-pointer appearance-none rounded-md border border-white/30 bg-black/40 transition-colors checked:border-green-500 checked:bg-green-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-400"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none absolute left-1 top-1 h-4 w-4 text-white opacity-0 peer-checked:opacity-100"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-white">{t("Cold crash afterwards")}</span>
        <span className="mt-0.5 block text-sm font-normal leading-5 text-white/60">{description}</span>
      </span>
    </label>
  );
}

// Part of the form that moves a batch to conditioning. Saved by rackToConditioning.
export function ColdCrashFormSection({ batch }: { batch: Batch }) {
  const { t } = useTranslation();
  const planned = resolveColdCrash(batch);
  const [enabled, setEnabled] = useState(planned !== null);
  const [fields, setFields] = useState(() => initialFields(batch));

  // Follow changes made in the dry hop planner on the same page.
  const saved = JSON.stringify(planned);
  useEffect(() => {
    setEnabled(planned !== null);
    setFields(initialFields(batch));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch.id, saved]);

  if (planned?.doneDate) return null;
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-4">
      <input type="hidden" name="cold_crash_form" value="1" />
      <ColdCrashCheckbox
        name="cold_crash"
        checked={enabled}
        description={t("Adds the start and end of a cold crash to the calendar.")}
        onChange={setEnabled}
      />
      {enabled && (
        <div className="mt-4">
          {keepsFollowing(batch, fields.startDate) && (
            <input type="hidden" name="cold_crash_follows_dry_hops" value="1" />
          )}
          <ColdCrashFields batch={batch} value={fields} onChange={setFields} />
        </div>
      )}
    </div>
  );
}

// Shown while a batch is conditioning.
export default function ColdCrashCard({
  batch,
  ownsBatch,
  onChange,
}: {
  batch: Batch;
  ownsBatch: boolean;
  onChange: (changes: ColdCrashChanges) => void;
}) {
  const { t, language } = useTranslation();
  const { save, saving, error } = useColdCrash(batch.id, onChange);
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState(() => initialFields(batch));
  const crash = resolveColdCrash(batch);

  function formatDate(date: string) {
    return new Date(`${date}T12:00:00`).toLocaleDateString(language === "nb" ? "nb-NO" : undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }

  function openEditor() {
    setFields(initialFields(batch));
    setEditing(true);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await save({
      plan: {
        startDate: keepsFollowing(batch, fields.startDate) ? null : fields.startDate,
        days: Number(fields.days),
        temperature: fields.temperature === "" ? null : Number(fields.temperature),
      },
    });
    if (saved) setEditing(false);
  }

  return (
    <section
      id="cold-crash"
      aria-labelledby="cold-crash-heading"
      className="mb-5 mt-5 scroll-mt-6 rounded-xl border border-white/10 bg-white/[0.04] p-5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="cold-crash-heading" className="text-lg font-semibold text-green-300">
          {t("Cold crash")}
        </h3>
        {crash?.doneDate && <p className="shrink-0 text-sm font-medium text-green-300">✓ {t("Done")}</p>}
      </div>

      {editing ? (
        <form onSubmit={(event) => void submit(event)} className="mt-4">
          <ColdCrashFields batch={batch} value={fields} onChange={setFields} />
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              disabled={saving || !fields.startDate}
              className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-60"
            >
              {saving ? t("Saving…") : crash ? t("Save changes") : t("Add to calendar")}
            </button>
            <button type="button" disabled={saving} onClick={() => setEditing(false)} className={secondaryButtonClass}>
              {t("Cancel")}
            </button>
          </div>
        </form>
      ) : crash ? (
        <>
          {crash.startDate && crash.endDate ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-3 sm:gap-3">
              {[
                { label: crash.doneDate ? t("Started") : t("Starts"), date: crash.startDate },
                { label: crash.doneDate ? t("Done") : t("Ends"), date: crash.endDate },
              ].map(({ label, date }) => (
                <div key={label} className={factClass}>
                  <p className="text-xs font-medium uppercase tracking-wide text-white/50">{label}</p>
                  <p className="whitespace-nowrap font-medium text-white sm:mt-1">
                    <time dateTime={date}>{formatDate(date)}</time>
                  </p>
                </div>
              ))}
              {crash.temperature !== null && (
                <div className={factClass}>
                  <p className="text-xs font-medium uppercase tracking-wide text-white/50">{t("Temperature")}</p>
                  <p className="whitespace-nowrap font-medium text-white sm:mt-1">
                    <UnitAwareText text={`${crash.temperature} °C`} />
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm leading-5 text-white/60">
              {t("The cold crash starts when dry hopping is done, but the dry hops have no dates yet. Set them above, or choose your own date.")}
            </p>
          )}
          {!crash.doneDate && (
            <p className="mt-3 text-sm leading-5 text-white/60">
              {t("Check that the gravity is stable before you start.")}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            {crash.doneDate ? (
              <button type="button" disabled={saving} onClick={() => void save({ doneDate: null })} className={secondaryButtonClass}>
                {t("Not done yet")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save({ doneDate: todayKey() })}
                  className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-60"
                >
                  {t("Mark as done")}
                </button>
                <button type="button" disabled={saving} onClick={openEditor} className={secondaryButtonClass}>
                  {t("Change")}
                </button>
              </>
            )}
            <button type="button" disabled={saving} onClick={() => void save({ plan: null })} className={secondaryButtonClass}>
              {t("Remove")}
            </button>
          </div>
          {crash.startDate && (
            <p className="mt-4 text-sm text-white/60">
              {ownsBatch ? (
                <>
                  {t("These dates are in your brew calendar.")}{" "}
                  <Link href="/calendar" className="font-semibold text-amber-200 underline underline-offset-4">
                    {t("Open calendar")}
                  </Link>
                </>
              ) : (
                t("These dates are in the batch owner's brew calendar.")
              )}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="mt-2 text-sm leading-5 text-white/60">
            {t("Plan when to chill the batch so yeast and hops settle. The dates are added to the calendar.")}
          </p>
          <button type="button" onClick={openEditor} className={`mt-4 ${secondaryButtonClass}`}>
            {t("Plan cold crash")}
          </button>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
    </section>
  );
}
