"use client";

import { notFound, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { QRCodeSVG } from "qrcode.react";
import BackButton from "@/app/components/BackButton";
import BatchloggMark from "@/app/components/BatchloggMark";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import PageLoading from "@/app/components/PageLoading";
import type { PrintRecipe } from "@/lib/brewing/printSheet";
import type { ReplayData } from "@/lib/brewing/replay";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { recipeFromBatch } from "@/lib/recipes/fromBatch";
import { scaleRecipe } from "@/lib/recipes/scaleRecipe";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import BatchReport, { type ReportOptions } from "./BatchReport";
import BrewDaySheet from "./BrewDaySheet";
import { useDateText } from "./PrintParts";
import RecipeSheet from "./RecipeSheet";

type Sheet = "recipe" | "brew-day" | "report";
type Loaded = {
  recipe: PrintRecipe | null;
  brewedOn: string | null;
  replay: { name: string | null; data: ReplayData; canViewGraph: boolean } | null;
};

const SHEET_NAMES: Record<Sheet, string> = { recipe: "Recipe", "brew-day": "Brew day sheet", report: "Batch report" };

async function loadRecipe(id: string, userId: string): Promise<Loaded> {
  const { data, error } = await supabaseBrowser.from("recipes").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return { recipe: data, brewedOn: null, replay: null };
}

async function loadBatch(id: string): Promise<Loaded> {
  const [{ data: batch, error }, response] = await Promise.all([
    supabaseBrowser.from("batches").select("*").eq("id", id).maybeSingle(),
    fetch(`/api/batches/${encodeURIComponent(id)}/replay`, { cache: "no-store" }),
  ]);
  if (error) throw error;
  if (!response.ok && response.status !== 404) throw new Error(`Could not load the batch report (${response.status})`);
  return {
    recipe: batch && { ...recipeFromBatch(batch, batch.user_id, []), name: batch.name, type: batch.type },
    brewedOn: batch?.startdato ?? null,
    replay: response.ok ? await response.json() : null,
  };
}

export default function PrintPage({ params, searchParams }: {
  params: { kind: string; id: string };
  searchParams: { sheet?: string | string[]; volume?: string | string[] };
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const dateText = useDateText();
  const { kind, id } = params;
  if (kind !== "recipe" && kind !== "batch") notFound();
  const sheets: Sheet[] = kind === "batch" ? ["report", "brew-day", "recipe"] : ["recipe", "brew-day"];
  const [sheet, setSheet] = useState<Sheet>(sheets.find((name) => name === searchParams.sheet) ?? sheets[0]);
  const [options, setOptions] = useState<ReportOptions>({ notes: true, graph: true, pictures: false });
  const [showCode, setShowCode] = useState(true);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data: { session } } = await supabaseBrowser.auth.getSession();
      if (!session) {
        router.replace("/auth/login");
        return;
      }
      const result = await (kind === "batch" ? loadBatch(id) : loadRecipe(id, session.user.id));
      if (active) setLoaded(result);
    }
    load().catch((error) => {
      console.error("Could not load what to print", error);
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [id, kind, router]);

  const volume = Number(searchParams.volume);
  const recipe = loaded?.recipe && kind === "recipe" && volume > 0 && volume <= 100_000
    ? scaleRecipe(loaded.recipe, volume)
    : loaded?.recipe ?? null;
  const replay = loaded?.replay ?? null;
  const name = recipe?.name || replay?.name || (kind === "batch" ? t("Unnamed batch") : t("Unnamed recipe"));
  const sheetName = t(SHEET_NAMES[sheet]);
  const type = recipe?.type ?? replay?.data.batch.type ?? "";
  const details = recipe?.ingredients && !Array.isArray(recipe.ingredients) ? recipe.ingredients as Record<string, unknown> : {};
  const style = [details.beer_style, details.other_style].find((value): value is string => typeof value === "string" && Boolean(value));

  // Browsers suggest the title as the name of a PDF.
  useEffect(() => {
    if (loaded) document.title = `${name} – ${sheetName}`;
  }, [loaded, name, sheetName]);

  async function print() {
    try {
      // The desktop app replaces window.print with one that can be refused.
      await (window.print() as void | Promise<void>);
    } catch (error) {
      console.error("Could not print from the app", error);
      const query = new URLSearchParams({ sheet, ...(volume > 0 ? { volume: String(volume) } : {}) });
      if (isTauri()) await openUrl(`${window.location.origin}/print/${kind}/${encodeURIComponent(id)}?${query}`);
    }
  }

  let content: ReactNode = null;
  if (sheet === "report" && replay) {
    content = <BatchReport data={replay.data} recipe={recipe} options={{ ...options, graph: options.graph && replay.canViewGraph }} />;
  } else if (recipe && sheet === "brew-day") {
    content = <BrewDaySheet recipe={recipe} date={dateText(loaded?.brewedOn)} />;
  } else if (recipe && sheet === "recipe") {
    content = <RecipeSheet recipe={recipe} name={name} />;
  }
  const link = loaded && `${window.location.origin}${kind === "batch" ? "/batch-replay/" : "/my-recipes/"}${encodeURIComponent(id)}`;
  const paper = content && (
    <>
      <header>
        {showCode && link && <QRCodeSVG value={link} size={64} level="L" bgColor="#FFFFFF" />}
        <div className="title">
          <p className="muted">{sheetName}</p>
          <h1>{name}</h1>
          <p>{[type && t(type), style].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="brand">
          <BatchloggMark className="mark" />
          <span>Batchlogg</span>
        </div>
      </header>
      {content}
      <footer>{t("As of {date}").replace("{date}", dateText(Date.now(), "long"))}</footer>
    </>
  );

  const choices: [label: string, checked: boolean, change: (checked: boolean) => void][] = [
    ...(sheet === "report" ? [
      [t("Notes"), options.notes, (notes: boolean) => setOptions({ ...options, notes })],
      ...(replay?.canViewGraph ? [[t("Graph"), options.graph, (graph: boolean) => setOptions({ ...options, graph })]] : []),
      [t("Pictures"), options.pictures, (pictures: boolean) => setOptions({ ...options, pictures })],
    ] as [string, boolean, (checked: boolean) => void][] : []),
    [t("QR code"), showCode, setShowCode],
  ];

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-4xl rounded-xl border border-white/10 bg-black/60 p-4 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-3 z-20"><BackButton /></div>
        <div className="absolute right-4 top-3 z-20"><MenuOverlay current={kind === "batch" ? "batchhistorikk" : "recipes"} /></div>
        <PageHeading title={t("Print")} subtitle={t("Black text on white paper, with as little ink as possible.")} />
        {failed ? (
          <p role="alert" className="text-center text-red-200">{t("This could not be loaded. Please try again.")}</p>
        ) : !loaded ? (
          <PageLoading as="p" className="py-8 text-center text-white/60">{t("Loading…")}</PageLoading>
        ) : (
          <>
            <div role="group" aria-label={t("What to print")} className="mb-4 flex flex-wrap justify-center gap-2">
              {sheets.map((option) => (
                <button key={option} type="button" aria-pressed={sheet === option} onClick={() => setSheet(option)}
                  className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
                    sheet === option ? "border-white/40 bg-white/20 text-white" : "border-white/15 bg-white/5 text-white/70 hover:bg-white/10"
                  }`}>
                  {t(SHEET_NAMES[option])}
                </button>
              ))}
            </div>
            {paper ? (
              <>
                <div className="mb-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
                  {choices.map(([label, checked, change]) => (
                    <label key={label} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-white/85">
                      <input type="checkbox" checked={checked} onChange={(event) => change(event.target.checked)} className="h-5 w-5 accent-green-500" />
                      {label}
                    </label>
                  ))}
                  <button type="button" onClick={() => void print()}
                    className="min-h-11 rounded-lg border border-green-500 bg-green-700 px-6 font-semibold hover:bg-green-600">
                    {t("Print or save as PDF")}
                  </button>
                </div>
                <div className="print-paper rounded-md p-5 shadow-2xl sm:p-10">{paper}</div>
                {createPortal(<div className="print-root print-paper">{paper}</div>, document.body)}
              </>
            ) : (
              <p className="py-8 text-center text-white/70">{t("This recipe or batch was not found, or you don’t have access to it.")}</p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
