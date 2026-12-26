"use client";

import { useState } from "react";
import BackButton from "@/app/components/BackButton";
import BatchEntryGuide from "@/app/components/BatchEntryGuide";
import DatePickerInput from "@/app/components/DatePickerInput";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { UnitInput, UnitSymbol } from "@/app/components/Units";
import VegetableFields from "@/app/components/VegetableFields";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { useRecipePrefill } from "@/lib/recipes/useRecipePrefill";
import { createBatch } from "../../actions";

const INPUT = "w-full rounded border border-white/20 bg-black/40 p-3";

export default function NewVegetableBatchPage({ params, searchParams }: {
  params: { id: string };
  searchParams?: { recipe?: string; brew_day?: string; plan?: string };
}) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const { recipe, loading, error } = useRecipePrefill(searchParams?.recipe, "Vegetables");

  return (
    <main className="flex min-h-screen justify-center px-6 py-12 text-white">
      <div className="w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-8 pt-16 backdrop-blur-md">
        <div className="absolute right-4 top-2 z-40 sm:top-4"><MenuOverlay current="kar" /></div>
        <div className="absolute left-4 top-2 z-40 sm:top-4"><BackButton href={`/kar/${params.id}`} /></div>
        <PageHeading title={t("New vegetable batch")} subtitle={t("For sauerkraut, kimchi, pickles, and other vegetables fermented with salt.")} />
        {error && <p role="alert" className="mb-4 text-red-300">{error}</p>}
        <BatchEntryGuide vesselId={params.id} batchType="Vegetables" recipeName={recipe?.name} />
        <form key={recipe?.id ?? "new-batch"} action={createBatch} onSubmit={() => setCreating(true)} className="flex flex-col gap-6">
          <input type="hidden" name="kar" value={params.id} />
          <input type="hidden" name="type" value="Vegetables" />
          {recipe?.id && <input type="hidden" name="recipe_id" value={recipe.id} />}
          {searchParams?.plan && <input type="hidden" name="planned_brew_id" value={searchParams.plan} />}
          {searchParams?.brew_day && <input type="hidden" name="brew_day_id" value={searchParams.brew_day} />}
          <label className="font-semibold">
            {t("Batch name")}
            <input name="name" defaultValue={recipe?.name ?? ""} placeholder={t("Example: Sauerkraut with caraway")} required className={`${INPUT} mt-1 font-normal`} />
          </label>
          <label className="font-semibold">
            {t("Jar or crock size")} (<UnitSymbol kind="volume" />)
            <UnitInput name="volume_l" kind="volume" min="0.01" defaultValue={recipe?.volume == null ? "" : String(recipe.volume)} required className={`${INPUT} mt-1 font-normal`} />
          </label>
          <div>
            <label htmlFor="start-date" className="mb-1 block font-semibold">{t("Start date")}</label>
            <DatePickerInput id="start-date" name="startdato" type="date" defaultValue={new Date().toISOString().split("T")[0]} required className={INPUT} />
          </div>
          <VegetableFields ingredients={recipe?.ingredients} process={recipe?.brew_process} />
          <label className="font-semibold">
            {t("Full process")}
            <PublicMentionTextarea name="full_process" defaultValue={recipe?.full_process ?? ""} placeholder={t("Describe the full process...")} className={`${INPUT} mt-1 h-40 font-normal`} />
          </label>
          <label className="font-semibold">
            {t("Notes")}
            <PublicMentionTextarea name="notes" defaultValue={recipe?.notes ?? ""} placeholder={t("Any additional notes about the batch...")} className={`${INPUT} mt-1 h-32 font-normal`} />
          </label>
          <button disabled={creating || loading} className="w-full rounded-lg border border-green-500 bg-green-500/10 px-4 py-3 font-semibold text-green-300 transition hover:bg-green-500/20 disabled:opacity-50">
            {creating ? t("Creating...") : t("Create batch")}
          </button>
        </form>
      </div>
    </main>
  );
}
