"use client";

import { useRef, useState } from "react";
import { UnitInput, UnitSymbol, useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";
import {
  DEFAULT_SALT, LOW_SALT, readVegetableProcess, readVegetableRows, SAFE_PH, saltNeeded, type SaltMethod, VEGETABLE_LIMITS,
} from "@/lib/recipes/vegetables";
import { formatQuantity } from "@/lib/units";

const INPUT = "w-full min-w-0 rounded border border-white/20 bg-black/40 p-3";
const METHODS: { method: SaltMethod; title: string; description: string }[] = [
  { method: "dry", title: "Dry salt", description: "The salt is worked into the vegetables, which make their own liquid. For sauerkraut and kimchi." },
  { method: "brine", title: "Brine", description: "The vegetables are covered with salt water. For cucumbers, carrots, and other whole or large pieces." },
];

const text = (value: number | null) => (value === null ? "" : String(value));

/** The vegetables, the salt, and the plan of a recipe or batch, with the salt worked out in grams. */
export default function VegetableFields({ ingredients, process }: { ingredients?: unknown; process?: unknown }) {
  const { t } = useTranslation();
  const { system } = useUnits();
  const saved = useRef(readVegetableProcess(process)).current;
  const nextId = useRef(1);
  const [rows, setRows] = useState(() => {
    const filled = readVegetableRows(ingredients).map(({ name, amount }) => ({ id: nextId.current++, name, amount }));
    return filled.length ? filled : [{ id: 0, name: "", amount: "" }];
  });
  // Weighing everything in one bowl is the usual way.
  const [together, setTogether] = useState(() => saved.total_weight !== null || rows.every((row) => !row.amount));
  const [method, setMethod] = useState<SaltMethod>(saved.salt_method);
  const [fields, setFields] = useState({
    salt_percent: text(process ? saved.salt_percent : DEFAULT_SALT[saved.salt_method]),
    total_weight: text(saved.total_weight),
    water: text(saved.water),
    temperature: text(saved.temperature),
    days: text(saved.days),
    target_ph: text(saved.target_ph),
  });
  const setField = (field: keyof typeof fields) => (value: string) => setFields((current) => ({ ...current, [field]: value }));
  const changeRow = (id: number, changes: { name?: string; amount?: string }) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...changes } : row)));

  function chooseMethod(next: SaltMethod) {
    // A percentage the brewer has written is kept.
    if (Number(fields.salt_percent) === DEFAULT_SALT[method]) setField("salt_percent")(String(DEFAULT_SALT[next]));
    setMethod(next);
  }

  function chooseWeighing(next: boolean) {
    const sum = rows.reduce((total, row) => total + Number(row.amount), 0);
    if (next && !fields.total_weight && sum > 0) setField("total_weight")(String(sum));
    setTogether(next);
  }

  const plan = { ...fields, total_weight: together ? fields.total_weight : "", salt_method: method };
  const listed = rows.map(({ name, amount }) => ({ name, amount: together ? "" : amount }));
  const { salt, salted } = saltNeeded(listed, plan);
  const grams = (value: number) => formatQuantity("g", value, system);
  const missingWater = method === "brine" && readVegetableProcess(plan).water === null;
  const lowSalt = fields.salt_percent !== "" && Number(fields.salt_percent) < LOW_SALT;

  return (
    <>
      <fieldset className="min-w-0">
        <legend className="mb-2 font-semibold">{t("Salting method")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {METHODS.map((option) => (
            <label
              key={option.method}
              className={`flex cursor-pointer gap-3 rounded-lg border p-4 transition focus-within:ring-2 focus-within:ring-green-300 ${
                method === option.method ? "border-green-400/60 bg-green-400/10" : "border-white/15 bg-white/[0.04] hover:bg-white/[0.08]"
              }`}
            >
              <input type="radio" checked={method === option.method} onChange={() => chooseMethod(option.method)} className="mt-1 accent-green-500" />
              <span>
                <span className="block font-semibold">{t(option.title)}</span>
                <span className="mt-1 block text-sm text-white/65">{t(option.description)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="min-w-0">
        <legend className="mb-1 font-semibold">{t("Vegetables and spices")}</legend>
        <p className="mb-3 text-sm text-white/60">{t("Weigh them after trimming. The salt is worked out from the total weight of the vegetables and the water.")}</p>
        <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {([[true, "Weigh everything together"], [false, "Weigh each ingredient"]] as const).map(([value, label]) => (
            <label key={label} className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="radio" checked={together === value} onChange={() => chooseWeighing(value)} className="accent-green-500" />
              {t(label)}
            </label>
          ))}
        </div>
        {together && (
          <label className="mb-3 block text-sm font-semibold">
            {t("Combined weight")} (<UnitSymbol kind="g" />)
            <UnitInput kind="g" min="0" required value={fields.total_weight} onValueChange={setField("total_weight")} className={`${INPUT} mt-1 text-base font-normal`} />
          </label>
        )}
        <div className="space-y-2">
          {rows.map((row, index) => (
            <div key={row.id} className={`grid gap-2 ${together ? "grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_minmax(5.5rem,8rem)_auto]"}`}>
              <input
                aria-label={`${t("Ingredient")} ${index + 1} ${t("name")}`}
                placeholder={t("Example: White cabbage")}
                maxLength={80}
                required={index === 0}
                value={row.name}
                onChange={(event) => changeRow(row.id, { name: event.target.value })}
                className={INPUT}
              />
              {!together && <UnitInput
                kind="g"
                aria-label={`${t("Ingredient")} ${index + 1} ${t("amount")}`}
                placeholder={system === "imperial" ? "oz" : "g"}
                min="0"
                value={row.amount}
                onValueChange={(amount) => changeRow(row.id, { amount })}
                className={INPUT}
              />}
              <button
                type="button"
                aria-label={`${t("Remove")} ${row.name || `${t("Ingredient")} ${index + 1}`}`}
                disabled={rows.length === 1}
                onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}
                className="min-w-11 rounded border border-white/20 bg-white/10 px-3 hover:bg-white/20 disabled:opacity-30"
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setRows((current) => [...current, { id: nextId.current++, name: "", amount: "" }])}
          className="mt-3 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
        >
          + {t("Add ingredient")}
        </button>
      </fieldset>

      <fieldset className="min-w-0 space-y-4 rounded-lg border border-white/15 bg-white/[0.04] p-4">
        <legend className="px-1 font-semibold">{t("Salt")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">
            {t(method === "brine" ? "Water" : "Added water, if any")} (<UnitSymbol kind="volume" />)
            <UnitInput kind="volume" min="0" value={fields.water} onValueChange={setField("water")} className={`${INPUT} mt-1 text-base font-normal`} />
          </label>
          <label className="block text-sm font-semibold">
            {t("Salt")} (%)
            <input
              type="number" inputMode="decimal" step="any" required
              min={VEGETABLE_LIMITS.salt[0]} max={VEGETABLE_LIMITS.salt[1]}
              value={fields.salt_percent}
              onChange={(event) => setField("salt_percent")(event.target.value)}
              className={`${INPUT} mt-1 text-base font-normal`}
            />
          </label>
        </div>
        {system === "metric" && <p className="text-sm text-white/60">{t("1 L of water weighs 1 kg.")}</p>}
        {lowSalt && (
          <p role="status" className="rounded-lg border border-amber-300/30 bg-amber-300/10 p-3 text-sm text-amber-100">
            {t("Less than 2% salt makes it easier for unwanted bacteria to grow. Use at least 2%.")}
          </p>
        )}
        <div role="status" className="rounded-lg border border-green-400/30 bg-green-400/10 p-4">
          <p className="text-sm text-white/70">{t("Salt needed")}</p>
          <p className="mt-1 text-2xl font-bold text-green-200">{salt === null || missingWater ? "—" : grams(salt)}</p>
          <p className="mt-1 text-sm text-white/60">
            {missingWater
              ? t("Enter the amount of water to work out the salt.")
              : salt === null
                ? t("Enter the weights to work out the salt.")
                : t(readVegetableProcess(plan).water !== null ? "{percent}% of {weight} vegetables and water" : "{percent}% of {weight} vegetables")
                    .replace("{percent}", fields.salt_percent).replace("{weight}", grams(salted) ?? "")}
          </p>
        </div>
        <p className="text-sm text-white/60">{t("Weigh the salt instead of using spoons, and choose salt without iodine.")}</p>
      </fieldset>

      <fieldset className="min-w-0 space-y-4 rounded-lg border border-white/15 bg-white/[0.04] p-4">
        <legend className="px-1 font-semibold">{t("Fermentation")}</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          {([
            ["temperature", `${t("Temperature")} (°C)`, VEGETABLE_LIMITS.temperature, "18", "any"],
            ["days", t("Number of days"), VEGETABLE_LIMITS.days, "21", "1"],
            ["target_ph", t("Target pH"), VEGETABLE_LIMITS.ph, "3.6", "any"],
          ] as const).map(([field, label, limits, placeholder, step]) => (
            <label key={field} className="block text-sm font-semibold">
              {label}
              <input
                type="number" inputMode="decimal" step={step} min={limits[0]} max={limits[1]} placeholder={placeholder}
                value={fields[field]}
                onChange={(event) => setField(field)(event.target.value)}
                className={`${INPUT} mt-1 text-base font-normal`}
              />
            </label>
          ))}
        </div>
        <p className="text-sm text-white/60">
          {t("The pH should fall below {ph}. Most vegetables end between 3.2 and 3.8.").replace("{ph}", String(SAFE_PH))}
        </p>
      </fieldset>

      <input
        type="hidden"
        name="vegetables_json"
        value={JSON.stringify({ ingredients: listed, process: plan })}
      />
    </>
  );
}
