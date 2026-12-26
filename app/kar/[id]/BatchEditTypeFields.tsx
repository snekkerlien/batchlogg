"use client";

import { useState } from "react";
import BaseLiquidField from "@/app/components/BaseLiquidField";
import BeerStyleSelect from "@/app/components/BeerStyleSelect";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { UnitInput, UnitSymbol, useUnits } from "@/app/components/Units";
import {
  BatchEditAdditiveFields,
  BatchEditFruitFields,
} from "./BatchEditAdditionFields";
import { useTranslation } from "@/lib/i18n/useTranslation";
import BrewProcessFields from "@/app/components/BrewProcessFields";
import { MaltExtractInput } from "@/app/components/MaltExtract";
import { renameMalt } from "@/lib/brewing/rememberedExtract";
import { useRememberedExtracts } from "@/lib/brewing/useRememberedExtracts";
import VegetableFields from "@/app/components/VegetableFields";
import { VEGETABLES } from "@/lib/recipes/vegetables";
import YeastFields from "@/app/components/YeastFields";
import YeastPackageCountField from "@/app/components/YeastPackageCountField";

type MaltRow = {
  name: string;
  amount: string;
  unit: string;
  ebc: string;
  extract: string;
};

type HopRow = {
  name: string;
  amount: string;
  unit: string;
  time: string;
  alpha: string;
  year: string;
  addition_type: "boil" | "whirlpool";
  temperature: string;
};

type DryHopRow = {
  name: string;
  amount: string;
  contact: string;
  alpha: string;
  year: string;
};

type IngredientRow = {
  name: string;
  amount: string;
  unit: string;
};

type BatchEditRecord = {
  type: string;
  other_style?: string | null;
  beer_subtype?: string | null;
  beer_style?: string | null;
  kit_url?: string | null;
  ibu?: number | string | null;
  ebc?: number | string | null;
  volume_l?: number | string | null;
  boil_volume_l?: number | string | null;
  boil_time?: number | string | null;
  malts?: Array<Partial<MaltRow>> | null;
  hops?: Array<
    Partial<HopRow> & { boil?: string | number | null }
  > | null;
  dry_hops?: Array<Partial<DryHopRow>> | null;
  honey_type?: string | null;
  honey_amount?: number | string | null;
  base_liquid?: string | null;
  base_liquid_amount?: number | string | null;
  fruits?: IngredientRow[] | null;
  juice_type?: string | null;
  sugar_amount?: number | string | null;
  yeast?: string | null;
  yeast_package_count?: number | null;
  yeasts?: unknown;
  brew_process?: unknown;
  ingredients?: IngredientRow[] | null;
  additives?: string | null;
  full_process?: string | null;
  notes?: string | null;
};

const inputClass = "w-full min-w-0 rounded border border-white/20 bg-black/40 p-3";
const rowClass =
  "grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(6rem,0.7fr)_minmax(5rem,0.5fr)_auto]";
const maltRowClass =
  "grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(5rem,0.5fr)_minmax(4.5rem,0.4fr)_minmax(8rem,0.6fr)_auto]";

function valueOrEmpty(value: string | number | null | undefined): string {
  return value == null ? "" : String(value);
}

export default function BatchEditTypeFields({
  batch,
}: {
  batch: BatchEditRecord;
}) {
  const { label } = useUnits();
  const { t } = useTranslation();
  const [malts, setMalts] = useState<MaltRow[]>(
    () =>
      batch.malts?.map((malt) => ({
        name: malt.name ?? "",
        amount: valueOrEmpty(malt.amount),
        unit: malt.unit ?? "kg",
        ebc: valueOrEmpty(malt.ebc),
        extract: valueOrEmpty(malt.extract),
      })) ?? []
  );
  const [hops, setHops] = useState<HopRow[]>(
    () =>
      batch.hops?.map((hop) => ({
        name: hop.name ?? "",
        amount: valueOrEmpty(hop.amount),
        unit: hop.unit ?? "g",
        time: valueOrEmpty(hop.time ?? hop.boil),
        alpha: valueOrEmpty(hop.alpha),
        year: valueOrEmpty(hop.year),
        addition_type: hop.addition_type === "whirlpool" ? "whirlpool" : "boil",
        temperature: valueOrEmpty(hop.temperature),
      })) ?? []
  );
  const [dryHops, setDryHops] = useState<DryHopRow[]>(
    () =>
      batch.dry_hops?.map((hop) => ({
        name: hop.name ?? "",
        amount: valueOrEmpty(hop.amount),
        contact: valueOrEmpty(hop.contact),
        alpha: valueOrEmpty(hop.alpha),
        year: valueOrEmpty(hop.year),
      })) ?? []
  );
  const [ingredients, setIngredients] = useState<IngredientRow[]>(
    () =>
      batch.ingredients?.map((ingredient) => ({
        name: ingredient.name ?? "",
        amount: valueOrEmpty(ingredient.amount),
        unit: ingredient.unit ?? "",
      })) ?? []
  );
  const [beerSubtype, setBeerSubtype] = useState(
    batch.beer_subtype ?? "all_grain"
  );
  const [beerStyle, setBeerStyle] = useState(batch.beer_style ?? "");

  const remembered = useRememberedExtracts();

  function updateMalt(index: number, changes: Partial<MaltRow>) {
    setMalts((current) =>
      current.map((malt, rowIndex) =>
        rowIndex === index ? { ...malt, ...changes } : malt
      )
    );
  }

  function updateHop(index: number, changes: Partial<HopRow>) {
    setHops((current) =>
      current.map((hop, rowIndex) =>
        rowIndex === index ? { ...hop, ...changes } : hop
      )
    );
  }

  function updateDryHop(index: number, changes: Partial<DryHopRow>) {
    setDryHops((current) =>
      current.map((hop, rowIndex) =>
        rowIndex === index ? { ...hop, ...changes } : hop
      )
    );
  }

  function updateIngredient(index: number, changes: Partial<IngredientRow>) {
    setIngredients((current) =>
      current.map((ingredient, rowIndex) =>
        rowIndex === index ? { ...ingredient, ...changes } : ingredient
      )
    );
  }

  const isBeer = batch.type === "Beer";
  const isBraggot = batch.type === "Braggot";
  const isAllGrain = isBeer && beerSubtype === "all_grain";
  const juiceTypeLabel =
    batch.type === "Wine" ? t("Grape / Juice type") : t("Juice type");
  const sugarAmountLabel =
    batch.type === "Wine" || batch.type === "Cider"
      ? t("Sugar added (optional)")
      : t("Sugar amount");
  const fullProcessPlaceholder = {
    Beer: t("Mash schedule, hop schedule, fermentation plan..."),
    Braggot: t("Mash schedule, honey addition, fermentation plan..."),
    Mead: t("Rehydration, pitching, degassing schedule, fermentation notes..."),
    Wine: t("Crushing, maceration, punch-downs, temperature..."),
    Cider: t("Describe the fermentation process, rehydration, temperature, etc."),
    Seltzer: t("Describe the fermentation process, nutrient schedule, temperature..."),
    Other: t("Describe the full process..."),
  }[batch.type] ?? t("Describe the full process...");

  return (
    <>
      {isBeer && (
        <>
          <div>
            <label className="mb-1 block font-semibold">{t("Brewing method")}</label>
            <select
              name="beer_subtype"
              value={beerSubtype}
              onChange={(event) => setBeerSubtype(event.target.value)}
              required
              className={inputClass}
            >
              <option value="all_grain">{t("All-grain")}</option>
              <option value="fresh_wort_kit">{t("Fresh wort kit")}</option>
              <option value="malt_extract_kit">{t("Malt extract kit")}</option>
            </select>
          </div>
          <BeerStyleSelect
            id="edit-beer-style"
            value={beerStyle}
            onChange={setBeerStyle}
          />
          {beerSubtype !== "all_grain" && (
            <div>
              <label className="mb-1 block font-semibold">{t("Kit link")}</label>
              <input
                name="kit_url"
                type="url"
                defaultValue={batch.kit_url ?? ""}
                placeholder="https://example.com/kit"
                className={inputClass}
              />
            </div>
          )}
        </>
      )}

      {(isBeer || isBraggot) && (
        <>
          <input
            type="hidden"
            name="malts_json"
            value={JSON.stringify(isBeer && !isAllGrain ? [] : malts)}
          />
          <input
            type="hidden"
            name="hops_json"
            value={JSON.stringify(isBeer && !isAllGrain ? [] : hops)}
          />
          {isBeer && beerSubtype === "fresh_wort_kit" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block font-semibold">
                IBU ({t("from kit")})
                <input
                  name="ibu"
                  type="number"
                  min="0"
                  step="any"
                  defaultValue={
                    batch.beer_subtype === "fresh_wort_kit"
                      ? valueOrEmpty(batch.ibu)
                      : ""
                  }
                  required
                  className={`${inputClass} mt-1 font-normal`}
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
                    batch.beer_subtype === "fresh_wort_kit"
                      ? valueOrEmpty(batch.ebc)
                      : ""
                  }
                  required
                  className={`${inputClass} mt-1 font-normal`}
                />
              </label>
            </div>
          )}
          {isBeer && (
            <input
              type="hidden"
              name="dry_hops_json"
              value={JSON.stringify(dryHops)}
            />
          )}

          {(!isBeer || isAllGrain) && (
            <>
              {isBeer && (
                <div>
                  <label className="mb-1 block font-semibold">
                    {t("Boil volume")} (<UnitSymbol kind="volume" />)
                  </label>
                  <UnitInput
                    name="boil_volume_l"
                    kind="volume"
                    defaultValue={valueOrEmpty(
                      batch.boil_volume_l ?? batch.volume_l
                    )}
                    required
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label className="mb-2 block font-semibold">{t("Malt additions")}</label>
                <div className="space-y-3">
                  {malts.map((malt, index) => (
                    <div key={index} className={isBeer ? maltRowClass : rowClass}>
                      <input
                        aria-label={`${t("Malt")} ${index + 1} ${t("name")}`}
                        placeholder={t("Malt type")}
                        value={malt.name}
                        onChange={(event) =>
                          updateMalt(index, isBeer ? renameMalt(malt, event.target.value, remembered) : { name: event.target.value })
                        }
                        className={`${inputClass} col-span-2 sm:col-span-1`}
                      />
                      <UnitInput
                        kind="kg"
                        value={malt.amount}
                        onValueChange={(amount) => updateMalt(index, { amount })}
                        placeholder={`${t("Amount")} (${label("kg")})`}
                        className={inputClass}
                      />
                      <input
                        aria-label={`${t("Malt")} ${index + 1} EBC`}
                        type="number"
                        min="0"
                        step="any"
                        placeholder="EBC"
                        value={malt.ebc}
                        onChange={(event) =>
                          updateMalt(index, { ebc: event.target.value })
                        }
                        className={inputClass}
                      />
                      {isBeer && (
                        <MaltExtractInput
                          malt={malt}
                          index={index}
                          onChange={(extract) => updateMalt(index, { extract })}
                          className={`${inputClass} col-span-2 sm:col-span-1`}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setMalts((current) =>
                            current.filter((_, rowIndex) => rowIndex !== index)
                          )
                        }
                        className="col-span-2 rounded border border-white/20 bg-white/10 px-3 py-2 sm:col-span-1"
                      >
                        {t("Remove")}
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setMalts((current) => [
                      ...current,
                      { name: "", amount: "", unit: "kg", ebc: "", extract: "" },
                    ])
                  }
                  className="mt-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm"
                >
                  + {t("Add malt")}
                </button>
              </div>

              <div>
                <label className="mb-2 block font-semibold">{t("Hop additions")}</label>
                <div className="space-y-3">
                  {hops.map((hop, index) => (
                    <div key={index} className="space-y-2">
                      <input
                        aria-label={`${t("Hop")} ${index + 1} ${t("name")}`}
                        placeholder={t("Hop type")}
                        value={hop.name}
                        onChange={(event) =>
                          updateHop(index, { name: event.target.value })
                        }
                        className={inputClass}
                      />
                      <select
                        aria-label={`${t("Hop")} ${index + 1} ${t("addition type")}`}
                        value={hop.addition_type}
                        onChange={(event) =>
                          updateHop(index, {
                            addition_type: event.target.value as "boil" | "whirlpool",
                          })
                        }
                        className={inputClass}
                      >
                        <option value="boil">{t("Boil addition")}</option>
                        <option value="whirlpool">{t("Whirlpool / hop stand")}</option>
                      </select>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(5rem,0.6fr)_minmax(5rem,0.6fr)_minmax(6rem,0.8fr)_minmax(6rem,0.8fr)_minmax(6rem,0.8fr)_auto]">
                        <input
                          aria-label={`${t("Hop")} ${index + 1} ${t("alpha acid percentage")}`}
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          placeholder={t("Alpha (%)")}
                          value={hop.alpha}
                          onChange={(event) =>
                            updateHop(index, { alpha: event.target.value })
                          }
                          className={inputClass}
                        />
                        <input
                          aria-label={`${t("Hop")} ${index + 1} ${t("crop year")}`}
                          type="number"
                          min="1900"
                          step="1"
                          placeholder={t("Year")}
                          value={hop.year}
                          onChange={(event) =>
                            updateHop(index, { year: event.target.value })
                          }
                          className={inputClass}
                        />
                        <UnitInput
                          kind="g"
                          value={hop.amount}
                          onValueChange={(amount) => updateHop(index, { amount })}
                          placeholder={`${t("Amount")} (${label("g")})`}
                          className={inputClass}
                        />
                        <input
                          aria-label={`${t("Hop")} ${index + 1} ${t("boil time in minutes")}`}
                          type="number"
                          min="0"
                          step="any"
                          required={Boolean(
                            hop.name.trim() || hop.amount.trim() || hop.alpha.trim()
                          )}
                          placeholder={
                            hop.addition_type === "whirlpool"
                              ? t("Stand (min)")
                              : t("Boil (min)")
                          }
                          value={hop.time}
                          onChange={(event) =>
                            updateHop(index, { time: event.target.value })
                          }
                          className={inputClass}
                        />
                        {hop.addition_type === "whirlpool" && (
                          <input
                            aria-label={`${t("Hop")} ${index + 1} ${t("whirlpool temperature in Celsius")}`}
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            required={Boolean(
                              hop.name.trim() || hop.amount.trim() || hop.alpha.trim()
                            )}
                            placeholder={t("Temp (°C)")}
                            value={hop.temperature}
                            onChange={(event) =>
                              updateHop(index, { temperature: event.target.value })
                            }
                            className={inputClass}
                          />
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setHops((current) =>
                              current.filter((_, rowIndex) => rowIndex !== index)
                            )
                          }
                          className="col-span-2 rounded border border-white/20 bg-white/10 px-3 py-2 sm:col-span-1"
                        >
                          {t("Remove")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setHops((current) => [
                      ...current,
                      {
                        name: "",
                        amount: "",
                        unit: "g",
                        time: "",
                        alpha: "",
                        year: "",
                        addition_type: "boil",
                        temperature: "",
                      },
                    ])
                  }
                  className="mt-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm"
                >
                  + {t("Add hop")}
                </button>
                <p className="mt-2 text-sm text-white/65">
                  {t("Whirlpool IBU is estimated from the hop-stand duration and temperature. The estimate is zero below 60°C.")}
                </p>
              </div>

              <div>
                <label className="mb-1 block font-semibold">
                  {t(isBeer ? "Total boil time" : "Boil time")} ({t("minutes")})
                </label>
                <input
                  name="boil_time"
                  type="number"
                  min="0"
                  step="1"
                  defaultValue={valueOrEmpty(batch.boil_time)}
                  className={inputClass}
                />
              </div>
              {isBeer && <BrewProcessFields value={batch.brew_process} />}
            </>
          )}

          {isBeer && (
            <div>
              <label className="mb-2 block font-semibold">{t("Dry hop additions")}</label>
              <div className="space-y-3">
                {dryHops.map((hop, index) => (
                  <div key={index} className="space-y-2">
                    <input
                      aria-label={`${t("Dry hop")} ${index + 1} ${t("name")}`}
                      placeholder={t("Hop type")}
                      value={hop.name}
                      onChange={(event) =>
                        updateDryHop(index, { name: event.target.value })
                      }
                      className={inputClass}
                    />
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(5rem,0.6fr)_minmax(5rem,0.6fr)_minmax(6rem,0.8fr)_minmax(6rem,0.8fr)_auto]">
                      <input
                        aria-label={`${t("Dry hop")} ${index + 1} ${t("alpha acid percentage")}`}
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        placeholder={t("Alpha (%)")}
                        value={hop.alpha}
                        onChange={(event) =>
                          updateDryHop(index, { alpha: event.target.value })
                        }
                        className={inputClass}
                      />
                      <input
                        aria-label={`${t("Dry hop")} ${index + 1} ${t("crop year")}`}
                        type="number"
                        min="1900"
                        step="1"
                        placeholder={t("Year")}
                        value={hop.year}
                        onChange={(event) =>
                          updateDryHop(index, { year: event.target.value })
                        }
                        className={inputClass}
                      />
                      <UnitInput
                        kind="g"
                        value={hop.amount}
                        onValueChange={(amount) =>
                          updateDryHop(index, { amount })
                        }
                        placeholder={`${t("Amount")} (${label("g")})`}
                        className={inputClass}
                      />
                      <input
                        aria-label={`${t("Dry hop")} ${index + 1} ${t("contact time in days")}`}
                        type="number"
                        min="0"
                        step="any"
                        placeholder={t("Days")}
                        value={hop.contact}
                        onChange={(event) =>
                          updateDryHop(index, { contact: event.target.value })
                        }
                        className={inputClass}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDryHops((current) =>
                            current.filter((_, rowIndex) => rowIndex !== index)
                          )
                        }
                        className="col-span-2 rounded border border-white/20 bg-white/10 px-3 py-2 sm:col-span-1"
                      >
                        {t("Remove")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  setDryHops((current) => [
                    ...current,
                    { name: "", amount: "", contact: "", alpha: "", year: "" },
                  ])
                }
                className="mt-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm"
              >
                + {t("Add dry hop")}
              </button>
            </div>
          )}
        </>
      )}

      {isBraggot && (
        <>
          <div>
            <label className="mb-1 block font-semibold">{t("Honey type")}</label>
            <input
              name="honey_type"
              defaultValue={batch.honey_type ?? ""}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">
              {t("Honey amount")} (<UnitSymbol kind="kg" />)
            </label>
            <UnitInput
              name="honey_amount"
              kind="kg"
              defaultValue={valueOrEmpty(batch.honey_amount)}
              className={inputClass}
            />
          </div>
        </>
      )}

      {batch.type === "Mead" && (
        <>
          <BaseLiquidField
            defaultName={batch.base_liquid ?? ""}
            defaultAmount={valueOrEmpty(batch.base_liquid_amount)}
          />
          <div>
            <label className="mb-1 block font-semibold">{t("Honey type")}</label>
            <input
              name="honey_type"
              defaultValue={batch.honey_type ?? ""}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block font-semibold">
              {t("Honey amount")} (<UnitSymbol kind="kg" />)
            </label>
            <UnitInput
              name="honey_amount"
              kind="kg"
              defaultValue={valueOrEmpty(batch.honey_amount)}
              className={inputClass}
            />
          </div>
          <BatchEditFruitFields defaultValue={batch.fruits ?? []} />
        </>
      )}

      {(batch.type === "Wine" || batch.type === "Cider") && (
        <div>
          <label className="mb-1 block font-semibold">{juiceTypeLabel}</label>
          <input
            name="juice_type"
            defaultValue={batch.juice_type ?? ""}
            className={inputClass}
          />
        </div>
      )}

      {(batch.type === "Wine" ||
        batch.type === "Cider" ||
        batch.type === "Seltzer") && (
        <div>
          <label className="mb-1 block font-semibold">
            {sugarAmountLabel} (<UnitSymbol kind="kg" />)
          </label>
          <UnitInput
            name="sugar_amount"
            kind="kg"
            defaultValue={valueOrEmpty(batch.sugar_amount)}
            className={inputClass}
          />
        </div>
      )}

      {batch.type === "Other" && (
        <>
          <input
            type="hidden"
            name="ingredients_json"
            value={JSON.stringify(ingredients)}
          />
          <div>
            <label className="mb-2 block font-semibold">{t("Ingredients")}</label>
            <div className="space-y-2">
              {ingredients.map((ingredient, index) => (
                <div key={index} className={rowClass}>
                  <input
                    aria-label={`${t("Ingredient")} ${index + 1} ${t("name")}`}
                    placeholder={t("Ingredient name")}
                    value={ingredient.name}
                    onChange={(event) =>
                      updateIngredient(index, { name: event.target.value })
                    }
                    className={`${inputClass} col-span-2 sm:col-span-1`}
                  />
                  <input
                    aria-label={`${t("Ingredient")} ${index + 1} ${t("amount")}`}
                    placeholder={t("Amount")}
                    value={ingredient.amount}
                    onChange={(event) =>
                      updateIngredient(index, { amount: event.target.value })
                    }
                    className={inputClass}
                  />
                  <input
                    aria-label={`${t("Ingredient")} ${index + 1} ${t("unit")}`}
                    placeholder={t("Unit")}
                    value={ingredient.unit}
                    onChange={(event) =>
                      updateIngredient(index, { unit: event.target.value })
                    }
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setIngredients((current) =>
                        current.filter((_, rowIndex) => rowIndex !== index)
                      )
                    }
                    className="col-span-2 rounded border border-white/20 bg-white/10 px-3 py-2 sm:col-span-1"
                  >
                    {t("Remove")}
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setIngredients((current) => [
                  ...current,
                  { name: "", amount: "", unit: "" },
                ])
              }
              className="mt-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm"
            >
              + {t("Add ingredient")}
            </button>
          </div>

        </>
      )}

      {batch.type === VEGETABLES ? (
        <VegetableFields ingredients={batch.ingredients} process={batch.brew_process} />
      ) : (
        <>
          {batch.type === "Other"
            ? <YeastPackageCountField defaultValue={batch.yeast_package_count} />
            : <YeastFields recipe={batch} />}
          <BatchEditAdditiveFields defaultValue={batch.additives ?? ""} />
        </>
      )}
      <div>
        <label className="mb-1 block font-semibold">{t("Full process")}</label>
        <PublicMentionTextarea
          name="full_process"
          defaultValue={batch.full_process ?? ""}
          placeholder={fullProcessPlaceholder}
          rows={8}
          className={`${inputClass} h-40 resize-y`}
        />
      </div>
      <div>
        <label className="mb-1 block font-semibold">{t("Notes")}</label>
        <PublicMentionTextarea
          name="notes"
          defaultValue={batch.notes ?? ""}
          placeholder={t("Any additional notes about the batch...")}
          rows={6}
          className={`${inputClass} h-32 resize-y`}
        />
      </div>
    </>
  );
}
