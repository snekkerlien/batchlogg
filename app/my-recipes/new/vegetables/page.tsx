"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import FormField from "@/app/components/FormField";
import PageHeading from "@/app/components/PageHeading";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { UnitInput, UnitSymbol } from "@/app/components/Units";
import VegetableFields from "@/app/components/VegetableFields";
import { useTranslation } from "@/lib/i18n/useTranslation";
import BackButton from "../../BackButton";
import MenuOverlay from "../../MenuOverlay";
import RecipeCreationError from "../RecipeCreationError";
import { submitRecipe } from "../submitRecipe";

const INPUT = "w-full rounded border border-white/20 bg-black/40 p-3";

export default function NewVegetableRecipePage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const result = await submitRecipe(new FormData(event.currentTarget));
    if (result?.success) {
      router.push("/my-recipes");
      return;
    }
    if (result) setError(result.error ?? "Could not save the recipe.");
    setSaving(false);
  }

  return (
    <main className="flex min-h-screen justify-center px-6 py-12 text-white">
      <div className="w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-8 pt-16 backdrop-blur-md">
        <div className="absolute right-4 top-2 z-40 sm:top-4"><MenuOverlay /></div>
        <div className="absolute left-4 top-2 z-40 sm:top-4"><BackButton /></div>
        <PageHeading title={t("New vegetable recipe")} subtitle={t("For sauerkraut, kimchi, pickles, and other vegetables fermented with salt.")} />
        <RecipeCreationError error={error} />
        <form onSubmit={save} aria-busy={saving} className="flex flex-col gap-6">
          <input type="hidden" name="type" value="Vegetables" />
          <FormField id="recipe-name" label={t("Recipe name")} required>
            <input id="recipe-name" name="name" maxLength={120} placeholder={t("Example: Sauerkraut with caraway")} className={INPUT} required />
          </FormField>
          <FormField id="recipe-volume" label={<>{t("Jar or crock size")} (<UnitSymbol kind="volume" />)</>} required>
            <UnitInput id="recipe-volume" name="volume" kind="volume" min="0.01" required className={INPUT} />
          </FormField>
          <VegetableFields />
          <FormField id="recipe-process" label={t("Full process")}>
            <PublicMentionTextarea id="recipe-process" name="full_process" placeholder={t("Describe the full process...")} className={`${INPUT} h-40`} />
          </FormField>
          <FormField id="recipe-notes" label={t("Notes")}>
            <PublicMentionTextarea id="recipe-notes" name="notes" placeholder={t("Any additional notes about the recipe...")} className={`${INPUT} h-32`} />
          </FormField>
          <button disabled={saving} className="rounded-lg border border-green-500 bg-green-700 px-4 py-3 font-semibold hover:bg-green-600 disabled:opacity-60">
            {saving ? t("Saving...") : t("Save recipe")}
          </button>
        </form>
      </div>
    </main>
  );
}
