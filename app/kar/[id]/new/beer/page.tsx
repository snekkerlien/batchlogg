"use client";

import { useEffect, useState } from "react";
import * as Actions from "../../actions";
import MenuOverlay from "./MenuOverlay";
import BackButton from "./BackButton";
import BatchEntryGuide from "@/app/components/BatchEntryGuide";
import DatePickerInput from "@/app/components/DatePickerInput";
import BrewProcessFields from "@/app/components/BrewProcessFields";
import GravityField from "@/app/components/GravityField";
import { GuessedExtractNote, MaltExtractInput } from "@/app/components/MaltExtract";
import { rememberedExtract, renameMalt } from "@/lib/brewing/rememberedExtract";
import { useRememberedExtracts } from "@/lib/brewing/useRememberedExtracts";
import { estimateGravity } from "@/lib/brewing/gravityEstimate";
import YeastFields from "@/app/components/YeastFields";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { useRecipePrefill } from "../../../../../lib/recipes/useRecipePrefill";
import { UnitInput, UnitSymbol, useUnits } from "../../../../components/Units";
import BeerStyleSelect from "@/app/components/BeerStyleSelect";
import {
  BatchInventoryProvider,
  InventoryAdditiveFields,
  InventoryIngredientSelect,
} from "@/app/components/InventoryUsageFields";
import { useTranslation } from "@/lib/i18n/useTranslation";


export default function NewBeerPage({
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
    useRecipePrefill(searchParams?.recipe, "Beer");

  // Dynamic malt list
  const [malts, setMalts] = useState<
    { name: string; amount: string; ebc: string; extract: string }[]
  >([]);

  function addMalt() {
    setMalts([...malts, { name: "", amount: "", ebc: "", extract: "" }]);
  }

  function removeMalt(index: number) {
    const updated = [...malts];
    updated.splice(index, 1);
    setMalts(updated);
  }

  // Dynamic hop list
  const [hops, setHops] = useState<
  { name: string; amount: string; time: string; alpha: string; year: string; addition_type: "boil" | "whirlpool"; temperature: string }[]
>([]);

  function addHop() {
    setHops([...hops, { name: "", amount: "", time: "", alpha: "", year: "", addition_type: "boil", temperature: "" }]);
  }

  function removeHop(index: number) {
    const updated = [...hops];
    updated.splice(index, 1);
    setHops(updated);
  }
  const [dryHops, setDryHops] = useState<
   { name: string; amount: string; contact: string; alpha: string; year: string }[]
>([]);

function addDryHop() {
  setDryHops([...dryHops, { name: "", amount: "", contact: "", alpha: "", year: "" }]);
}

function removeDryHop(index: number) {
  const updated = [...dryHops];
  updated.splice(index, 1);
  setDryHops(updated);
}

const [boilVolume, setBoilVolume] = useState("");
const [volume, setVolume] = useState("");
const [og, setOg] = useState("");
const [process, setProcess] = useState({ efficiency: "", attenuation: "" });
const [beerSubtype, setBeerSubtype] = useState("");
const [beerStyle, setBeerStyle] = useState("");
const remembered = useRememberedExtracts();
const estimate = estimateGravity({ malts: beerSubtype === "all_grain" ? malts : null, volume, ...process });

useEffect(() => {
if (!recipe) return;
const recipeIngredients =
  recipe.ingredients && !Array.isArray(recipe.ingredients)
    ? (recipe.ingredients as Record<string, unknown>)
    : null;
const storedSubtype = recipeIngredients?.beer_subtype;
setBeerStyle(
  typeof recipeIngredients?.beer_style === "string"
    ? recipeIngredients.beer_style
    : ""
);
const isKitSubtype =
  storedSubtype === "fresh_wort_kit" || storedSubtype === "malt_extract_kit";
setBeerSubtype(
  storedSubtype === "fresh_wort_kit"
    ? "fresh_wort_kit"
    : storedSubtype === "malt_extract_kit"
      ? "malt_extract_kit"
      : "all_grain"
);
setOg(String(recipe.og ?? ""));
setVolume(recipe.volume == null ? "" : String(recipe.volume));
  setBoilVolume(recipe.boil_volume == null ? "" : String(recipe.boil_volume));
  setMalts(
    Array.isArray(recipe.malts)
      ? recipe.malts.map((malt: any) => ({
          ...malt,
          amount: String(malt.amount ?? ""),
          ebc: String(malt.ebc ?? ""),
          extract: String(malt.extract ?? ""),
        }))
      : []
  );
  setHops(
    Array.isArray(recipe.hops)
      ? recipe.hops.map((hop: any) => ({
          ...hop,
          amount: String(hop.amount ?? ""),
          time: String(hop.time ?? ""),
          alpha: String(hop.alpha ?? ""),
          year: String(hop.year ?? ""),
          addition_type: hop.addition_type === "whirlpool" ? "whirlpool" : "boil",
          temperature: String(hop.temperature ?? ""),
        }))
      : []
  );
  setDryHops(
    Array.isArray(recipe.dry_hops) && recipe.dry_hops.length > 0
      ? recipe.dry_hops.map((hop: any) => ({
          ...hop,
          amount: String(hop.amount ?? ""),
          contact: String(hop.contact ?? ""),
          alpha: String(hop.alpha ?? ""),
          year: String(hop.year ?? ""),
        }))
      : isKitSubtype && Array.isArray(recipe.hops)
        ? recipe.hops.map((hop: any) => ({
            name: hop.name ?? "",
            amount: String(hop.amount ?? ""),
            contact: "",
            alpha: String(hop.alpha ?? ""),
            year: String(hop.year ?? ""),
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
        <h1 className="text-4xl font-bold mb-2 text-center">{t("New Beer Batch")}</h1>
        <p className="text-center opacity-80 mb-10">
          {t("Fill out the details below to start a new beer batch.")}
        </p>

        

        {recipeError && <p role="alert" className="text-red-300 mb-4">{recipeError}</p>}
        <BatchEntryGuide
          vesselId={params.id}
          batchType="Beer"
          beerSubtype={beerSubtype}
          recipeName={recipe?.name}
        />
        <form
          key={recipe?.id ?? "new-batch"}
          action={Actions.createBatch}
          className="w-full"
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
          <input type="hidden" name="type" value="Beer" />

          <div>
            <label htmlFor="beer-subtype" className="mb-2 block font-semibold">
              {t("Brewing method")}
            </label>
            <select
              id="beer-subtype"
              name="beer_subtype"
              value={beerSubtype}
              onChange={(event) => setBeerSubtype(event.target.value)}
              required
              className="w-full rounded-lg border border-white/20 bg-zinc-900 p-3"
            >
              <option value="">{t("Choose a brewing method")}</option>
              <option value="all_grain">{t("All-grain")}</option>
              <option value="fresh_wort_kit">{t("Fresh wort kit")}</option>
              <option value="malt_extract_kit">{t("Malt extract kit")}</option>
            </select>
          </div>

          {beerSubtype && (
            <BeerStyleSelect
              id="beer-style"
              value={beerStyle}
              onChange={setBeerStyle}
            />
          )}

          {beerSubtype && (
            <>
          {/* Batch name */}
          <div>
            <label className="mb-2 block font-semibold">
              {beerSubtype === "all_grain" ? t("Batch name") : t("Batch / kit name")}
            </label>
            <input
              name="name"
              defaultValue={recipe?.name ?? ""}
              placeholder={t("Example: Pale Ale, IPA, Stout")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {beerSubtype !== "all_grain" && (
            <div>
              <label className="mb-2 block font-semibold">{t("Kit link (optional)")}</label>
              <input
                name="kit_url"
                type="url"
                defaultValue={
                  recipe?.ingredients && !Array.isArray(recipe.ingredients)
                    ? String((recipe.ingredients as Record<string, unknown>).kit_url ?? "")
                    : ""
                }
                placeholder="https://example.com/kit"
                className="w-full rounded-lg border border-white/20 bg-black/40 p-3"
              />
            </div>
          )}

          {/* Volume */}
          <div>
            <label className="mb-2 block font-semibold">{t("Volume")} (<UnitSymbol kind="volume" />)</label>
            <UnitInput
              name="volume_l"
              kind="volume"
              placeholder={t("Final batch volume")}
              value={volume}
              onValueChange={setVolume}
              required
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />

          </div>

          {beerSubtype === "all_grain" && (
          <div>
            <label className="mb-2 block font-semibold">{t("Boil Volume")} (<UnitSymbol kind="volume" />)</label>
            <UnitInput
              name="boil_volume_l"
              kind="volume"
              placeholder={t("Volume before boil")}
              value={boilVolume}
              onValueChange={setBoilVolume}
              required
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>
          )}


          {/* Start date */}
          <div>
            <label className="mb-2 block font-semibold">{t("Start date")}</label>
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
            <label className="mb-2 block font-semibold">{t("Original Gravity (OG)")}</label>
            <GravityField
              name="og"
              value={og}
              estimate={estimate?.og ?? null}
              onChange={(value) => setOg(value ?? "")}
              fillIn={false}
              placeholder={t("Example: 1.050")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {beerSubtype === "fresh_wort_kit" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block font-semibold">
                IBU ({t("from kit")})
                <input
                  name="ibu"
                  type="number"
                  min="0"
                  step="any"
                  defaultValue={
                    recipe?.ingredients &&
                    !Array.isArray(recipe.ingredients) &&
                    (recipe.ingredients as Record<string, unknown>).beer_subtype === "fresh_wort_kit"
                      ? String(recipe.ibu ?? "")
                      : ""
                  }
                  required
                  className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3 font-normal"
                />
              </label>
              <label className="block font-semibold">
                EBC ({t("from kit")})
                <input
                  name="ebc"
                  type="number"
                  min="0"
                  step="any"
                  defaultValue={
                    recipe?.ingredients &&
                    !Array.isArray(recipe.ingredients) &&
                    (recipe.ingredients as Record<string, unknown>).beer_subtype === "fresh_wort_kit"
                      ? String(recipe.ebc ?? "")
                      : ""
                  }
                  required
                  className="mt-1 w-full rounded border border-white/20 bg-black/40 p-3 font-normal"
                />
              </label>
            </div>
          )}

          {beerSubtype === "all_grain" && (
          <div>
  <label className="block mb-2 font-semibold">{t("Malt additions")}</label>

  {malts.map((m, i) => (
  <div
    key={i}
    className="flex flex-col md:flex-row md:flex-wrap md:items-start gap-2 mb-2 w-full"
  >
    {/* Malt type */}
    <InventoryIngredientSelect
      selectionKey={`malt:${i}`}
      placeholder={t("Malt type")}
      category="malts"
      className="p-3 rounded bg-black/40 border border-white/20 flex-1 min-w-[240px]"
      value={m.name}
      onChange={(value) => {
        const updated = [...malts];
        updated[i] = renameMalt(malts[i], value, remembered);
        setMalts(updated);
      }}
      onItemSelect={(item) => {
        if (!item) return;
        setMalts((current) =>
          current.map((malt, index) =>
            index === i
              ? { ...malt, ebc: item.ebc != null ? String(item.ebc) : malt.ebc, extract: rememberedExtract(remembered, item.name) }
              : malt
          )
        );
      }}
    />

    {/* Amount */}
    <UnitInput
      kind="kg"
      placeholder={`${t("Amount")} (${label("kg")})`}
      className="p-3 rounded bg-black/40 border border-white/20 w-32"
      value={m.amount}
      onValueChange={(value) => {
        const updated = [...malts];
        updated[i].amount = value;
        setMalts(updated);
      }}
    />

    <input
      type="number"
      min="0"
      step="any"
      placeholder={t("EBC")}
      aria-label={`${t("Malt")} ${i + 1} EBC`}
      required
      className="w-24 rounded-lg border border-white/20 bg-black/40 p-3"
      value={m.ebc}
      onChange={(event) => {
        const updated = [...malts];
        updated[i].ebc = event.target.value;
        setMalts(updated);
      }}
    />

    <MaltExtractInput
      malt={m}
      index={i}
      className="w-32 rounded-lg border border-white/20 bg-black/40 p-3"
      onChange={(extract) => setMalts(malts.map((malt, index) => (index === i ? { ...malt, extract } : malt)))}
    />

    {/* Remove */}
    <button
      type="button"
      onClick={() => removeMalt(i)}
      className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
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
  <GuessedExtractNote names={estimate?.guessed ?? []} />
</div>
)}

{/* Hidden JSON field */}
<input
  type="hidden"
  name="malts_json"
  value={JSON.stringify(beerSubtype === "all_grain" ? malts : [])}
/>

          {/* Dynamic hop additions */}
          {beerSubtype === "all_grain" && (
          <div>
  <label className="block mb-2 font-semibold">{t("Hop additions")}</label>

  {hops.map((h, i) => (
  <div
    key={i}
    className="w-full mb-4 space-y-2"
  >
    {/* Hop type */}
    <InventoryIngredientSelect
      selectionKey={`hop:${i}`}
      placeholder={t("Hop type")}
      category="hops"
      className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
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
  aria-label={`${t("Hop")} ${i + 1} ${t("addition type")}`}
  value={h.addition_type}
  onChange={(event) => {
    const updated = [...hops];
    updated[i].addition_type = event.target.value as "boil" | "whirlpool";
    setHops(updated);
  }}
  className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
>
  <option value="boil">{t("Boil addition")}</option>
  <option value="whirlpool">{t("Whirlpool / hop stand")}</option>
</select>

<div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(6.5rem,0.8fr)_minmax(5rem,0.6fr)_minmax(7rem,1fr)_minmax(9rem,1.4fr)_auto]">

    <input
  placeholder={t("Alpha (%)")}
      type="number"
      min="0.1"
      max="100"
      step="any"
      required
  className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
  value={h.alpha}
  onChange={(e) => {
    const updated = [...hops];
    updated[i].alpha = e.target.value;
    setHops(updated);
  }}
/>


<input
  placeholder={t("Year")}
  type="text"
  className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
  value={h.year}
  onChange={(e) => {
    const updated = [...hops];
    updated[i].year = e.target.value;
    setHops(updated);
  }}
/>


    {/* Amount */}
    <UnitInput
      kind="g"
      placeholder={`${t("Amount")} (${label("g")})`}
      className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
      value={h.amount}
      onValueChange={(value) => {
        const updated = [...hops];
        updated[i].amount = value;
        setHops(updated);
      }}
    />

    {/* Boil time */}
    <input
      placeholder={h.addition_type === "whirlpool" ? t("Stand time (min)") : t("Boil time (min)")}
      type="text"
      required={Boolean(h.name || h.amount || h.alpha)}
      className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
      value={h.time}
      onChange={(e) => {
        const updated = [...hops];
        updated[i].time = e.target.value;
        setHops(updated);
      }}
    />

    {h.addition_type === "whirlpool" && (
      <input
        aria-label={`${t("Hop")} ${i + 1} ${t("whirlpool temperature in Celsius")}`}
        placeholder={t("Temperature (°C)")}
        type="number"
        min="0"
        max="100"
        step="any"
        required={Boolean(h.name || h.amount || h.alpha)}
        className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
        value={h.temperature}
        onChange={(e) => {
          const updated = [...hops];
          updated[i].temperature = e.target.value;
          setHops(updated);
        }}
      />
    )}

    {/* Remove */}
    <button
      type="button"
      onClick={() => removeHop(i)}
      className="col-span-2 justify-self-end rounded-lg border border-white/20 bg-white/10 px-4 py-3 text-sm hover:bg-white/20 sm:col-span-1 sm:justify-self-auto"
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
)}

{/* Dry hop additions */}
{beerSubtype && (
<div>
  <label className="mb-2 block font-semibold">
    {t("Dry hop additions")}
  </label>

  {dryHops.map((h, i) => (
    <div
      key={i}
      className="w-full mb-4 space-y-2"
    >
      {/* Hop type */}
      <InventoryIngredientSelect
        selectionKey={`dryhop:${i}`}
        placeholder={t("Hop type")}
        category="hops"
        className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
        value={h.name}
        onChange={(value) => {
          const updated = [...dryHops];
          updated[i].name = value;
          setDryHops(updated);
        }}
        onItemSelect={(item) => {
          if (!item) return;
          setDryHops((current) =>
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

<div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(6.5rem,0.8fr)_minmax(5rem,0.6fr)_minmax(7rem,1fr)_minmax(9rem,1.4fr)_auto]">

      {/* Alpha (%) */}
      <input
        placeholder={t("Alpha (%)")}
        type="number"
        min="0.1"
        max="100"
        step="any"
        required
        className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
        value={h.alpha}
        onChange={(e) => {
          const updated = [...dryHops];
          updated[i].alpha = e.target.value;
          setDryHops(updated);
        }}
      />

      {/* Year */}
      <input
        placeholder={t("Year")}
        type="text"
        className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
        value={h.year}
        onChange={(e) => {
          const updated = [...dryHops];
          updated[i].year = e.target.value;
          setDryHops(updated);
        }}
      />

      {/* Amount */}
      <UnitInput
        kind="g"
        placeholder={`${t("Amount")} (${label("g")})`}
        className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
        value={h.amount}
        onValueChange={(value) => {
          const updated = [...dryHops];
          updated[i].amount = value;
          setDryHops(updated);
        }}
      />

      {/* Contact time */}
      <input
        placeholder={t("Contact time (days)")}
        type="text"
        className="w-full min-w-0 rounded-lg border border-white/20 bg-black/40 p-3"
        value={h.contact}
        onChange={(e) => {
          const updated = [...dryHops];
          updated[i].contact = e.target.value;
          setDryHops(updated);
        }}
      />

      {/* Remove */}
      <button
        type="button"
        onClick={() => removeDryHop(i)}
        className="col-span-2 justify-self-end rounded-lg border border-white/20 bg-white/10 px-4 py-3 text-sm hover:bg-white/20 sm:col-span-1 sm:justify-self-auto"
      >
        {t("Remove")}
      </button>
</div>
    </div>
  ))}

  <button
    type="button"
    onClick={addDryHop}
    className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm"
  >
    + {t("Add dry hop")}
  </button>
</div>
)}

<input
  type="hidden"
  name="dry_hops_json"
  value={JSON.stringify(beerSubtype ? dryHops : [])}
/>





          {/* Hidden JSON field */}
          <input
            type="hidden"
            name="hops_json"
            value={JSON.stringify(
              beerSubtype === "all_grain" ? hops : []
            )}
          />

          {/* Boil time */}
          {beerSubtype === "all_grain" && (
          <div>
            <label className="mb-2 block font-semibold">{t("Total boil time (minutes)")}</label>
            <input
              name="boil_time"
              defaultValue={recipe?.boil_time ?? ""}
              type="number"
              step="1"
              placeholder={t("Example: 60")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>
          )}

          {beerSubtype === "all_grain" && <BrewProcessFields value={recipe?.brew_process} onChange={setProcess} />}

          {/* Yeast */}
          <YeastFields recipe={recipe} />

          {/* Additives */}
          <div>
            <label className="mb-2 block font-semibold">{t("Additives")}</label>
            <InventoryAdditiveFields defaultValue={recipe?.additives ?? ""} />
          </div>

          {/* Full process */}
          <div>
            <label className="mb-2 block font-semibold">{t("Full process")}</label>
            <PublicMentionTextarea
              name="full_process"
              defaultValue={recipe?.full_process ?? ""}
              placeholder={t("Mash schedule, hop schedule, fermentation plan...")}
              className="w-full p-3 rounded bg-black/40 border border-white/20 h-40"
            />
          </div>

          {/* Notes */}
          <div>
            <label className="mb-2 block font-semibold">{t("Notes")}</label>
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
            </>
          )}
          </BatchInventoryProvider>
          
        </form>
      </div>
    </main>
  );
}
