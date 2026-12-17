"use client";

import { useState } from "react";
import * as Actions from "../../actions";
import MenuOverlay from "./MenuOverlay";
import BackButton from "./BackButton";
import BatchEntryGuide from "@/app/components/BatchEntryGuide";
import DatePickerInput from "@/app/components/DatePickerInput";
import YeastPackageCountField from "@/app/components/YeastPackageCountField";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { useRecipePrefill } from "../../../../../lib/recipes/useRecipePrefill";
import { UnitInput, UnitSymbol } from "../../../../components/Units";
import {
  BatchInventoryProvider,
  InventoryAdditiveFields,
  InventoryIngredientSelect,
} from "@/app/components/InventoryUsageFields";
import { useTranslation } from "@/lib/i18n/useTranslation";

const WINE_JUICE_INVENTORY_FILTERS = [
  { category: "fermentables", subcategory: "Juice" },
  { category: "fruit", subcategory: "Grapes" },
  { category: "flavorings", subcategory: "Fruit / Grapes" },
];

export default function NewWinePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { recipe?: string; brew_day?: string };
}) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const { recipe, loading: recipeLoading, error: recipeError } =
    useRecipePrefill(searchParams?.recipe, "Wine");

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
        <h1 className="text-4xl font-bold mb-2 text-center">{t("New Wine Batch")}</h1>
        <p className="text-center opacity-80 mb-10">
          {t("Fill out the details below to start a new wine batch.")}
        </p>

        {recipeError && <p role="alert" className="text-red-300 mb-4">{recipeError}</p>}
        <BatchEntryGuide vesselId={params.id} batchType="Wine" recipeName={recipe?.name} />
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
          <input type="hidden" name="type" value="Wine" />

          {/* Batch name */}
          <div>
            <label className="block mb-1 font-semibold">{t("Batch name")}</label>
            <input
              name="name"
              defaultValue={recipe?.name ?? ""}
              placeholder={t("Example: Cabernet Sauvignon")}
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
              placeholder={t("Example: 20")}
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
              placeholder={t("Example: 1.090")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
              required
            />
          </div>

          {/* Grape / Juice type */}
          <div>
            <label className="block mb-1 font-semibold">{t("Grape / Juice type")}</label>
            <InventoryIngredientSelect
              name="juice_type"
              selectionKey="juice"
              inventoryFilters={WINE_JUICE_INVENTORY_FILTERS}
              trackAmount
              amountFieldName="inventory_juice_amount"
              defaultValue={recipe?.juice_type ?? ""}
              placeholder={t("Grape / Juice type")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
          </div>

          {/* Sugar (optional) */}
          <div>
            <label className="block mb-1 font-semibold">{t("Sugar added (optional)")} (<UnitSymbol kind="kg" />)</label>
            <InventoryIngredientSelect
              selectionKey="sugar"
              placeholder={t("Sugar inventory item")}
              category="fermentables"
              subcategory="Sugar"
              enabledOnly
              className="w-full p-3 rounded bg-black/40 border border-white/20 mb-2"
            />
            <UnitInput
              name="sugar_amount"
              kind="kg"
              defaultValue={recipe?.sugar_amount == null ? "" : String(recipe.sugar_amount)}
              placeholder={t("Example: 1.5 kg")}
              className="w-full p-3 rounded bg-black/40 border border-white/20"
            />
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
              placeholder={t("Crushing, maceration, punch-downs, temperature...")}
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
