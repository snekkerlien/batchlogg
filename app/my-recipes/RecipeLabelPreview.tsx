"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type RecipeLabel = {
  fileName: string;
  contentType: string;
  url: string;
};

export default function RecipeLabelPreview({ recipeId }: { recipeId: string }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState<RecipeLabel | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadLabel() {
      try {
        const response = await fetch(
          `/api/recipes/${encodeURIComponent(recipeId)}/label-design`,
          { cache: "no-store", credentials: "include" }
        );
        const result: { label?: RecipeLabel | null; error?: string } = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Could not load label design");
        }
        if (active) setLabel(result.label ?? null);
      } catch (loadError) {
        console.error("Could not load recipe label design preview", loadError);
        if (active) {
          setError(loadError instanceof Error ? loadError.message : t("Could not load label design"));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadLabel();
    return () => {
      active = false;
    };
  }, [recipeId, t]);

  if (loading) {
    return <p className="text-xs text-white/45">{t("Loading label design…")}</p>;
  }
  if (error) {
    return <p role="alert" className="text-xs text-red-200">{t(error)}</p>;
  }
  if (!label) return null;

  return (
    <section className="rounded-lg bg-black/20 p-3">
      <h3 className="text-sm font-medium text-white/70">{t("Label design")}</h3>
      <p className="mt-1 truncate text-xs text-white/45" title={label.fileName}>
        {label.fileName}
      </p>
      {label.contentType === "application/pdf" ? (
        <a
          href={label.url}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex text-sm text-white/75 underline underline-offset-4 hover:text-white"
        >
          {t("Open label design")}
        </a>
      ) : (
        <a
          href={label.url}
          target="_blank"
          rel="noreferrer"
          aria-label={t("Open label design")}
          className="mt-2 flex w-full justify-center"
        >
          <Image
            src={label.url}
            alt={label.fileName}
            width={1200}
            height={800}
            unoptimized
            className="max-h-[30rem] w-auto max-w-full object-contain"
          />
        </a>
      )}
    </section>
  );
}
