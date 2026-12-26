"use client";

import { useCallback, useEffect, useState } from "react";
import { ebcToHex } from "@/app/components/BeerColorGlass";
import KegGraphic, { DEFAULT_BEER_COLOR } from "@/app/components/KegGraphic";
import PageHeading from "@/app/components/PageHeading";
import { TAPROOM_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { getMessage } from "@/lib/i18n/messages";
import { useLoadedLanguage } from "@/lib/i18n/useLoadedLanguage";
import { guestGlassSizes } from "@/lib/taproom/pours";
import type { TapList } from "@/lib/taproom/tapList";

const REFRESH_MS = 45_000;
const NOTICE_MS = 10_000;
// Label links work for an hour. Reusing them keeps the images from loading again on every refresh.
const LABEL_LINK_MS = 45 * 60_000;

type Notice = { text: string; pourId?: string; failed?: boolean };

export default function TapListClient({
  token,
  initial,
  texts,
}: {
  token: string;
  initial: TapList;
  // Everything the page says, in the language it was opened in.
  texts: Record<string, string>;
}) {
  const [tapList, setTapList] = useState(initial);
  const [labelsAt, setLabelsAt] = useState(() => Date.now());
  const [closed, setClosed] = useState(false);
  const [pouring, setPouring] = useState("");
  const [choosing, setChoosing] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  // Guests rarely have an account, so the page follows the language of the person who shares it.
  const sameLanguage = tapList.language === initial.language;
  const otherLanguage = useLoadedLanguage(sameLanguage ? "en" : tapList.language);
  const language = sameLanguage ? initial.language : otherLanguage;
  const t = useCallback(
    (key: string) => (sameLanguage ? texts[key] : undefined) ?? getMessage(otherLanguage, key),
    [sameLanguage, texts, otherLanguage]
  );

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/taplist/${token}`, { cache: "no-store" });
      if (response.status === 404) {
        setClosed(true);
        return;
      }
      if (!response.ok) throw new Error(`Could not refresh the tap list (${response.status})`);
      const next: TapList = (await response.json()).tapList;
      const keepLabels = Date.now() - labelsAt < LABEL_LINK_MS;
      if (!keepLabels) setLabelsAt(Date.now());
      setTapList((current) => ({
        ...next,
        beers: next.beers.map((beer) => {
          const previous = current.beers.find(({ id }) => id === beer.id)?.labelUrl;
          const same = previous && beer.labelUrl && previous.split("?")[0] === beer.labelUrl.split("?")[0];
          return keepLabels && same ? { ...beer, labelUrl: previous } : beer;
        }),
      }));
      setClosed(false);
    } catch (error) {
      // The last known list stays on the screen until the connection is back.
      console.error("Could not refresh the tap list", error);
    }
  }, [token, labelsAt]);

  useEffect(() => {
    function refreshVisible() {
      if (document.visibilityState === "visible") void refresh();
    }
    const interval = window.setInterval(refreshVisible, REFRESH_MS);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function send(url: string, init: RequestInit, fallback: string) {
    const response = await fetch(url, init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || fallback);
    return body;
  }

  function showError(error: unknown, fallback: string) {
    const message = error instanceof Error && Object.hasOwn(TAPROOM_ERROR_KEYS, error.message) ? error.message : fallback;
    setNotice({ text: translateApiError(message, t, TAPROOM_ERROR_KEYS), failed: true });
  }

  async function pour(beerId: string, beerName: string, amount: number) {
    if (pouring) return;
    setPouring(beerId);
    try {
      const body = await send(
        `/api/taplist/${token}/pour`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ beer: beerId, amount }) },
        "Could not save the pour"
      );
      setChoosing("");
      setNotice({
        text: t("Cheers! {amount} L of {beer} logged.").replace("{amount}", String(amount)).replace("{beer}", () => beerName),
        pourId: body.pourId,
      });
    } catch (error) {
      showError(error, "Could not save the pour");
    }
    await refresh();
    setPouring("");
  }

  async function undo(pourId: string) {
    setNotice(null);
    try {
      await send(`/api/taplist/${token}/pour?pour=${pourId}`, { method: "DELETE" }, "Could not undo the pour");
    } catch (error) {
      showError(error, "Could not undo the pour");
    }
    await refresh();
  }

  return (
    <main lang={language} className="min-h-screen px-4 py-12 text-white sm:px-6">
      <div className="mx-auto max-w-5xl rounded-xl border border-white/10 bg-black/60 p-5 backdrop-blur-md sm:p-8">
        <PageHeading siteName={false} title={tapList.name || t("On tap")} />

        {closed ? (
          <p className="mt-10 text-center text-lg text-white/75">{t("This tap list is no longer shared.")}</p>
        ) : tapList.beers.length === 0 ? (
          <p className="mt-10 text-center text-lg text-white/75">{t("Nothing is on tap right now.")}</p>
        ) : (
          <ul className="mt-8 flex flex-wrap justify-center gap-5">
            {tapList.beers.map((beer) => (
              <li
                key={beer.id}
                className="flex w-full max-w-md flex-col rounded-xl border border-white/10 bg-white/5 p-5 sm:w-[22rem]"
              >
                <div className="flex items-start gap-4">
                  <KegGraphic
                    percent={beer.percent}
                    color={beer.ebc ? ebcToHex(beer.ebc) : DEFAULT_BEER_COLOR}
                    label={`${beer.percent}%`}
                  />
                  <div className="min-w-0 flex-1">
                    {beer.tap !== null && (
                      <span className="rounded-md bg-green-500/25 px-2 py-0.5 text-xs font-bold text-green-200">
                        {t("Tap")} {beer.tap}
                      </span>
                    )}
                    <h2 className="mt-1 break-words text-2xl font-bold leading-tight">{beer.name}</h2>
                    <p className="mt-1 text-white/70">
                      {[beer.style, beer.abv === null ? null : `${beer.abv.toFixed(1)}%`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {beer.labelUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={beer.labelUrl} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
                  )}
                </div>
                <p className={`mt-auto pt-4 text-sm font-semibold ${beer.low ? "text-amber-300" : "text-white/75"}`}>
                  {beer.percent === 0 || beer.glasses === 0
                    ? t("Nearly empty")
                    : beer.glasses === 1
                      ? t("About 1 glass left")
                      : t("About {count} glasses left").replace("{count}", String(beer.glasses))}
                </p>
                {tapList.guestsCanPour && choosing === beer.id && (
                  <div role="group" aria-label={t("Choose glass size")} className="mt-4">
                    <div className="grid grid-cols-4 gap-2">
                      {guestGlassSizes(tapList.glassSize).map((size) => (
                        <button
                          key={size}
                          type="button"
                          autoFocus={size === tapList.glassSize}
                          disabled={Boolean(pouring)}
                          onClick={() => void pour(beer.id, beer.name, size)}
                          className={`min-h-12 rounded-xl border px-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300 disabled:opacity-60 ${
                            size === tapList.glassSize
                              ? "border-green-400 bg-green-700 hover:bg-green-600"
                              : "border-white/20 bg-white/10 hover:bg-white/20"
                          }`}
                        >
                          {size} L
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(pouring)}
                      onClick={() => setChoosing("")}
                      className="mt-1 min-h-11 w-full text-sm text-white/70 underline underline-offset-4 hover:text-white"
                    >
                      {t("Cancel")}
                    </button>
                  </div>
                )}
                {tapList.guestsCanPour && choosing !== beer.id && (
                  <button
                    type="button"
                    disabled={Boolean(pouring)}
                    onClick={() => setChoosing(beer.id)}
                    className="mt-4 min-h-12 rounded-xl border border-green-300/40 bg-green-700 px-4 py-3 font-semibold transition hover:bg-green-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-300 disabled:opacity-60"
                  >
                    {t("I took a glass")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-6 z-[70] flex justify-center">
        {notice && (
          <div
            className={`pointer-events-auto flex items-center gap-4 rounded-xl border px-5 py-3 shadow-2xl ${
              notice.failed ? "border-amber-300/40 bg-amber-950" : "border-green-400/40 bg-zinc-900"
            }`}
          >
            <span>{notice.text}</span>
            {notice.pourId && (
              <button
                type="button"
                onClick={() => void undo(notice.pourId!)}
                className="min-h-10 shrink-0 font-semibold text-green-300 underline underline-offset-4"
              >
                {t("Undo")}
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
