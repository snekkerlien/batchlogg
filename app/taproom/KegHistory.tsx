"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TAPROOM_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { daysOnTap, summarizeKegs, type EmptiedKeg } from "@/lib/taproom/history";

const SHOWN = 6;

/** refreshKey changes when a keg has been emptied or filled. */
export default function KegHistory({ refreshKey }: { refreshKey: string }) {
  const { t, language } = useTranslation();
  const [kegs, setKegs] = useState<EmptiedKeg[] | null>(null);
  const [premiumRequired, setPremiumRequired] = useState(false);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/taproom/history", { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!active) return;
        if (response.status === 403) {
          setPremiumRequired(true);
          return;
        }
        if (!response.ok) throw new Error(body.error || "Could not load the keg history");
        setKegs(body.kegs ?? []);
        setError("");
      } catch (loadError) {
        const message = loadError instanceof Error ? loadError.message : "Could not load the keg history";
        if (active) setError(translateApiError(message, t, TAPROOM_ERROR_KEYS));
      }
    }
    void load();
    return () => { active = false; };
  }, [refreshKey, t]);

  async function remove(id: string) {
    try {
      const response = await fetch(`/api/taproom/history/${id}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not remove the keg from the history");
      setKegs((current) => current?.filter((keg) => keg.id !== id) ?? null);
      setError("");
    } catch (removeError) {
      const message = removeError instanceof Error ? removeError.message : "Could not remove the keg from the history";
      setError(translateApiError(message, t, TAPROOM_ERROR_KEYS));
    }
  }

  function days(count: number) {
    return count === 1 ? t("1 day") : t("{count} days").replace("{count}", String(count));
  }

  if (!kegs && !premiumRequired && !error) return null;
  const summary = kegs ? summarizeKegs(kegs) : null;

  return (
    <section aria-labelledby="taproom-history" className="mt-10 border-t border-white/10 pt-8">
      <h2 id="taproom-history" className="text-center text-2xl font-semibold text-green-300">{t("Keg history")}</h2>
      {premiumRequired ? (
        <p className="mx-auto mt-3 max-w-xl text-center text-sm text-white/70">
          {t("See how long each keg lasted and which beers went fastest. Your emptied kegs are saved, so the history is ready if you upgrade.")}{" "}
          <Link href="/premium" className="font-semibold text-green-300 underline underline-offset-4">{t("See Premium plan")}</Link>
        </p>
      ) : (
        <>
          {error && <p role="alert" className="mt-3 text-center text-sm text-amber-200">{error}</p>}
          {kegs && kegs.length === 0 && (
            <p className="mt-3 text-center text-sm text-white/60">
              {t("Kegs appear here when you mark them as kicked.")}
            </p>
          )}
          {kegs && kegs.length > 0 && summary && (
            <>
              <p className="mx-auto mt-3 max-w-xl text-center text-sm text-white/70">
                {summary.averageDays !== null &&
                  t("A keg lasts {days} on average.").replace("{days}", days(summary.averageDays))}{" "}
                {summary.fastest &&
                  t("{beer} went fastest.").replace("{beer}", () => summary.fastest!.beer_name)}
              </p>
              <ul className="mx-auto mt-5 max-w-2xl divide-y divide-white/10 rounded-xl border border-white/10 bg-white/5">
                {(showAll ? kegs : kegs.slice(0, SHOWN)).map((keg) => {
                  const lasted = daysOnTap(keg);
                  return (
                    <li key={keg.id} className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{keg.beer_name}</p>
                        <p className="text-xs text-white/60">
                          {[
                            `${Number(keg.volume_l)} L`,
                            keg.pours > 0
                              ? keg.pours === 1
                                ? t("1 glass logged")
                                : t("{count} glasses logged").replace("{count}", String(keg.pours))
                              : null,
                            t("Empty {date}").replace(
                              "{date}",
                              new Date(keg.emptied_at).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB")
                            ),
                          ].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="text-sm font-semibold text-green-200">{lasted === null ? "–" : days(lasted)}</span>
                        <button
                          type="button"
                          onClick={() => void remove(keg.id)}
                          aria-label={t("Remove {beer} from the history").replace("{beer}", () => keg.beer_name)}
                          title={t("Remove from the history")}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-lg text-white/50 hover:bg-white/10 hover:text-white"
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {kegs.length > SHOWN && (
                <button
                  type="button"
                  onClick={() => setShowAll((shown) => !shown)}
                  className="mx-auto mt-4 block text-sm font-semibold text-green-300 underline underline-offset-4"
                >
                  {showAll ? t("Show fewer") : t("Show all")}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
