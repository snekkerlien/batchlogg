"use client";

import { useEffect, useState } from "react";
import * as Actions from "../../actions";
import MenuOverlay from "./MenuOverlay";
import BackButton from "./BackButton";
import BatchEntryGuide from "@/app/components/BatchEntryGuide";
import DatePickerInput from "@/app/components/DatePickerInput";
import YeastPackageCountField from "@/app/components/YeastPackageCountField";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { useRecipePrefill } from "../../../../../lib/recipes/useRecipePrefill";
import { UnitInput, UnitSymbol, useUnits } from "../../../../components/Units";
import {
  BatchInventoryProvider,
  InventoryAdditiveFields,
  InventoryIngredientSelect,
  InventoryPreferenceFallback,
} from "@/app/components/InventoryUsageFields";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function NewBraggotPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { recipe?: string; brew_day?: string };
}) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const { label } = useUnits();
  const { recipe, loading: recipeLoading, error: recipeError } =
    useRecipePrefill(searchParams?.recipe, "Braggot");

  // Dynamic malt list
  const [malts, setMalts] = useState<
    { name: string; amount: string; unit: string; ebc: string }[]
  >([]);

  function addMalt() {
    setMalts([...malts, { name: "", amount: "", unit: "kg", ebc: "" }]);
  }

  function removeMalt(index: number) {
    const updated = [...malts];
    updated.splice(index, 1);
    setMalts(updated);
  }

  // Dynamic hop list
const [hops, setHops] = useState<
  { name: string; amount: string; unit: string; boil: string; alpha: string; year: string; addition_type: "boil" | "whirlpool"; temperature: string }[]
>([]);

function addHop() {
  setHops([...hops, { name: "", amount: "", unit: "g", boil: "", alpha: "", year: "", addition_type: "boil", temperature: "" }]);
}

function removeHop(index: number) {
  const updated = [...hops];
  updated.splice(index, 1);
  setHops(updated);
}

useEffect(() => {
  if (!recipe) return;
  setMalts(
    Array.isArray(recipe.malts)
      ? recipe.malts.map((malt: any) => ({
          name: malt.name ?? "",
          amount: String(malt.amount ?? ""),
          unit: "kg",
          ebc: String(malt.ebc ?? ""),
        }))
      : []
  );
  setHops(
    Array.isArray(recipe.hops)
      ? recipe.hops.map((hop: any) => ({
          name: hop.name ?? "",
          amount: String(hop.amount ?? ""),
          unit: "g",
          boil: String(hop.time ?? hop.boil ?? ""),
          alpha: String(hop.alpha ?? ""),
          year: String(hop.year ?? ""),
          addition_type: hop.addition_type === "whirlpool" ? "whirlpool" : "boil",
          temperature: String(hop.temperature ?? ""),
        }))
      : []
  );
}, [recipe]);

  return (
    <main className="min-h-screen px-6 py-12 text-white flex justify-center">
      <div className="bg-black/60 backdrop-blur-md p-8 rounded-xl w-full max-w-3xl border border-white/10">

        {/* MENU BUTTON */}
                <div className="absolute top-2 sm:top-4 right-4 z-40">
                  <MenuOverlay />
                </div>
        
                {/* BACK BUTTON */}
                <div className="absolute top-2 sm:top-4 left-4 z-40">
                  <BackButton />
                </div>

        {/* HEADER */}
        <h1 className="text-4xl font-bold mb-2 text-center">{t("New Braggot Batch")}</h1>
        <p className="text-center opacity-80 mb-10">
          {t("Fill out the details below to start a new braggot batch.")}
        </p>

        {recipeError && <p role="alert" className="text-red-300 mb-4">{recipeError}</p>}
        <BatchEntryGuide vesselId={params.id} batchType="Braggot" recipeName={recipe?.name} />
        <form
          key={recipe?.id ?? "new-batch"}
          action={Actions.createBatch}
          className="flex flex-col gap-6"
          onSubmit={() => setLoading(true)}
        >
          <BatchInventoryProvider
            recipeId={recipe?.id}
            recipe={recipe}
            className="flex flex-col gap-6"
          >
          {/* Hidden fields */}
          <input type="hidden" name="kar" value={params.id} />
          {searchParams?.brew_day && (
            <input type="hidden" name="brew_day_id" value={searchParams.brew_day} />
          )}
          <input type="hidden" name="type" value="Braggot" />

          {/* Batch name */}
          <div>
            <label className="block mb-1 font-semibold">{t("Batch name")}</label>
            <input
              name="name"
              defaultValue={recipe?.name ?? ""}
              placeholder={t("Example: Honey Ale Braggot")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {/* Volume */}
          <div>
            <label className="block mb-1 font-semibold">{t("Volume")} (<UnitSymbol kind="volume" />)</label>
            <UnitInput
              name="volume_l"
              kind="volume"
              defaultValue={recipe?.volume == null ? "" : String(recipe.volume)}
              placeholder={t("Example: 10")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {/* Start date */}
          <div>
            <label className="block mb-1 font-semibold">{t("Start date")}</label>
            <DatePickerInput
              name="startdato"
              type="date"
              defaultValue={new Date().toISOString().split("T")[0]}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {/* OG */}
          <div>
            <label className="block mb-1 font-semibold">{t("Original Gravity (OG)")}</label>
            <input
              name="og"
              defaultValue={recipe?.og ?? ""}
              type="number"
              step="0.001"
              placeholder={t("Example: 1.070")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {/* Dynamic malt additions */}
          <div>
  <label className="block mb-2 font-semibold">{t("Malt additions")}</label>

  {malts.map((m, i) => (
    <div
      key={i}
      className="flex flex-col md:flex-row md:flex-wrap md:items-start gap-2 mb-2 w-full"
    >
      <InventoryIngredientSelect
        selectionKey={`malt:${i}`}
        placeholder={t("Malt type (e.g. Pale Ale, Munich)")}
        category="malts"
        className="p-3 rounded bg-black/40 border border-white/20 w-full"
        value={m.name}
        onChange={(value) => {
          const updated = [...malts];
          updated[i].name = value;
          setMalts(updated);
        }}
        onItemSelect={(item) => {
          if (!item) return;
          setMalts((current) =>
            current.map((malt, index) =>
              index === i
                ? { ...malt, ebc: item.ebc != null ? String(item.ebc) : malt.ebc }
                : malt
            )
          );
        }}
      />

      <UnitInput
        kind="kg"
        placeholder={`${t("Amount")} (${label("kg")})`}
        className="p-3 rounded bg-black/40 border border-white/20 w-full md:w-24"
        value={m.amount}
        onValueChange={(value) => {
          const updated = [...malts];
          updated[i].amount = value;
          updated[i].unit = "kg";
          setMalts(updated);
        }}
      />

      <input
        type="number"
        min="0"
        step="any"
        placeholder="EBC"
        aria-label={`${t("Malt")} ${i + 1} EBC`}
        required
        className="w-full rounded-lg border border-white/20 bg-black/40 p-3 md:w-24"
        value={m.ebc}
        onChange={(event) => {
          const updated = [...malts];
          updated[i].ebc = event.target.value;
          setMalts(updated);
        }}
      />

      <button
        type="button"
        onClick={() => removeMalt(i)}
        className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm self-start md:self-auto"
      >
        {t("Remove")}
      </button>
    </div>
  ))}

  <button
    type="button"
    onClick={addMalt}
    className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
  >
    + {t("Add malt")}
  </button>
</div>

{/* Hop additions */}
<div>
  <label className="block mb-2 font-semibold">{t("Hop additions")}</label>

  {hops.map((h, i) => (
    <div
      key={i}
      className="w-full mb-4 space-y-2"
    >
      <InventoryIngredientSelect
        selectionKey={`hop:${i}`}
        placeholder={t("Hop type (e.g. Citra, Mosaic)")}
        category="hops"
        className="p-3 rounded bg-black/40 border border-white/20 w-full"
        value={h.name}
        onChange={(value) => {
          const updated = [...hops];
          updated[i].name = value;
          setHops(updated);
        }}
        onItemSelect={(item) => {
          if (!item) return;
          setHops((current) =>
            current.map((hop, index) =>
              index === i
                ? {
                    ...hop,
                    alpha: item.alpha_acid != null ? String(item.alpha_acid) : hop.alpha,
                    year: item.hop_year != null ? String(item.hop_year) : hop.year,
                  }
                : hop
            )
          );
        }}
      />

<select
  aria-label={t("Hop {index} addition type").replace("{index}", String(i + 1))}
  value={h.addition_type}
  onChange={(event) => {
    const updated = [...hops];
    updated[i].addition_type = event.target.value as "boil" | "whirlpool";
    setHops(updated);
  }}
  className="p-3 rounded bg-black/40 border border-white/20 w-full"
>
  <option value="boil">{t("Boil addition")}</option>
  <option value="whirlpool">{t("Whirlpool / hop stand")}</option>
</select>

<div className="grid grid-cols-2 gap-2 sm:grid-cols-[5rem_5rem_minmax(0,1fr)_minmax(0,1.4fr)_auto]">

      <input
        placeholder={t("Alpha (%)")}
        type="number"
        min="0.1"
        max="100"
        step="any"
        required
        className="p-3 rounded bg-black/40 border border-white/20 w-full"
        value={h.alpha}
        onChange={(e) => {
          const updated = [...hops];
          updated[i].alpha = e.target.value;
          setHops(updated);
        }}
      />

      <input
        placeholder={t("Year")}
        className="p-3 rounded bg-black/40 border border-white/20 w-full"
        value={h.year}
        onChange={(e) => {
          const updated = [...hops];
          updated[i].year = e.target.value;
          setHops(updated);
        }}
      />

      <UnitInput
        kind="g"
        placeholder={`${t("Amount")} (${label("g")})`}
        className="p-3 rounded bg-black/40 border border-white/20 w-full"
        value={h.amount}
        onValueChange={(value) => {
          const updated = [...hops];
          updated[i].amount = value;
          updated[i].unit = "g";
          setHops(updated);
        }}
      />

      <input
        placeholder={t(h.addition_type === "whirlpool" ? "Stand (min)" : "Boil (min)")}
        type="number"
        min="0"
        step="any"
        required={Boolean(h.name || h.amount || h.alpha)}
        className="p-3 rounded bg-black/40 border border-white/20 w-full"
        value={h.boil}
        onChange={(e) => {
          const updated = [...hops];
          updated[i].boil = e.target.value;
          setHops(updated);
        }}
      />

      {h.addition_type === "whirlpool" && (
        <input
          aria-label={t("Hop {index} whirlpool temperature in Celsius").replace("{index}", String(i + 1))}
          placeholder={t("Temperature (°C)")}
          type="number"
          min="0"
          max="100"
          step="any"
          required={Boolean(h.name || h.amount || h.alpha)}
          className="p-3 rounded bg-black/40 border border-white/20 w-full"
          value={h.temperature}
          onChange={(e) => {
            const updated = [...hops];
            updated[i].temperature = e.target.value;
            setHops(updated);
          }}
        />
      )}

      <button
        type="button"
        onClick={() => removeHop(i)}
        className="col-span-2 sm:col-span-1 px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
      >
        {t("Remove")}
      </button>
</div>
    </div>
  ))}

  <button
    type="button"
    onClick={addHop}
    className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
  >
    + {t("Add hop")}
  </button>
</div>

{/* Hidden JSON field */}
<input type="hidden" name="hops_json" value={JSON.stringify(hops.map((hop) => ({ ...hop, time: hop.boil })))} />



          {/* Hidden JSON field */}
          <input type="hidden" name="malts_json" value={JSON.stringify(malts)} />

          {/* Boil time */}
          <div>
            <label className="block mb-1 font-semibold">{t("Boil time (minutes)")}</label>
            <input
              name="boil_time"
              defaultValue={recipe?.boil_time ?? ""}
              type="number"
              step="1"
              placeholder={t("Example: 60")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>

          {/* Honey amount */}
          <div>
            <label className="block mb-1 font-semibold">{t("Honey type")}</label>
            <InventoryIngredientSelect
              name="honey_type"
              selectionKey="honey"
              trackAmount
              amountFieldName="inventory_honey_amount"
              defaultAmount={recipe?.honey_amount == null ? "" : String(recipe.honey_amount)}
              defaultAmountUnit="kg"
              defaultValue={recipe?.honey_type ?? ""}
              placeholder={t("Honey type")}
              category="fermentables"
              subcategory="Honey"
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
            <InventoryPreferenceFallback>
              <label className="block mb-1 font-semibold">{t("Honey amount")} (<UnitSymbol kind="kg" />)</label>
              <UnitInput
                name="honey_amount"
                kind="kg"
                defaultValue={recipe?.honey_amount == null ? "" : String(recipe.honey_amount)}
                placeholder={t("Example: 1.5")}
                className="w-full p-3 rounded bg-black/40 border border-white/20"
              />
            </InventoryPreferenceFallback>
          </div>

          {/* Yeast */}
          <div>
            <label className="block mb-1 font-semibold">{t("Yeast strain")}</label>
            <InventoryIngredientSelect
              name="yeast"
              selectionKey="yeast"
              trackAmount
              defaultValue={recipe?.yeast ?? ""}
              placeholder={t("Yeast strain")}
              category="yeast"
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>
          <YeastPackageCountField defaultValue={recipe?.yeast_package_count} />

          {/* Additives */}
          <div>
            <label className="block mb-1 font-semibold">{t("Additives")}</label>
            <InventoryAdditiveFields defaultValue={recipe?.additives ?? ""} />
          </div>

          {/* Full process */}
          <div>
            <label className="block mb-1 font-semibold">{t("Full process")}</label>
            <PublicMentionTextarea
              name="full_process"
              defaultValue={recipe?.full_process ?? ""}
              placeholder={t("Mash schedule, honey addition, fermentation plan...")}
              className="w-full p-3 rounded bg-black/40 border border-white/20 h-40"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="block mb-1 font-semibold">{t("Notes")}</label>
            <PublicMentionTextarea
              name="notes"
              defaultValue={recipe?.notes ?? ""}
              placeholder={t("Any additional notes about the batch...")}
              className="w-full p-3 rounded bg-black/40 border border-white/20 h-32"
            />
          </div>

          {/* Submit */}
          <button
            disabled={loading || recipeLoading}
            className="w-full rounded-lg border border-green-500 bg-green-500/10 px-4 py-3 font-semibold text-green-300 transition hover:bg-green-500/20 disabled:opacity-50"
          >
            {loading ? t("Creating...") : t("Create batch")}
          </button>

          </BatchInventoryProvider>
        </form>
      </div>
    </main>
  );
}
