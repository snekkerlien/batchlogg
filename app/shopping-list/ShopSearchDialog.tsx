"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SHOPPING_LIST_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { productName } from "@/lib/shop/catalogue";
import type { ShopOption, ShopSearch, WantedItem } from "@/lib/shop/matchProducts";

// Waits until the brewer has stopped typing.
const SEARCH_DELAY_MS = 350;
const MIN_LETTERS = 2;

/** Searches the shop's products for one item on the list, without leaving Batchlogg. */
export default function ShopSearchDialog({ item, onChoose, onClose }: {
  item: WantedItem;
  onChoose: (option: ShopOption) => void;
  onClose: () => void;
}) {
  const { t, locale } = useTranslation();
  const [query, setQuery] = useState(() => productName(item.name).slice(0, 100));
  const [found, setFound] = useState<ShopSearch | null>(null);
  const [isSearching, setIsSearching] = useState(true);
  const [error, setError] = useState("");
  const wanted = query.trim();
  const isLongEnough = wanted.length >= MIN_LETTERS;

  useEffect(() => {
    setError("");
    if (!isLongEnough) {
      setFound(null);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/shopping-list/shop/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item, query: wanted }),
        signal: abort.signal,
      })
        .then(async (response) => {
          const result: ShopSearch & { error?: string } = await response.json();
          if (!response.ok || !result.results) throw new Error(result.error);
          setFound(result);
          setIsSearching(false);
        })
        .catch((searchError) => {
          if (abort.signal.aborted) return;
          console.error("Could not search the shop", searchError);
          const message = "Could not reach the shop. Try again in a little while.";
          setFound(null);
          setIsSearching(false);
          setError(translateApiError((searchError as Error).message || message, t, SHOPPING_LIST_ERROR_KEYS));
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [isLongEnough, item, t, wanted]);

  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose]);

  const price = (option: ShopOption) =>
    new Intl.NumberFormat(locale, { style: "currency", currency: "NOK" })
      .format(Math.min(...Object.values(option.variants).map((variant) => variant.price)));

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-start justify-center bg-black/70 px-3 py-6 sm:px-4 sm:py-12">
      <div role="dialog" aria-modal="true" aria-labelledby="shop-search-title"
        className="flex max-h-full w-full max-w-xl flex-col rounded-xl border border-white/15 bg-zinc-900 text-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-5 pb-3">
          <h2 id="shop-search-title" className="min-w-0 break-words text-lg font-bold">
            {t("Find a product for {item}").replace("{item}", () => item.name)}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("Close")}
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="px-5 pb-3">
          <input type="search" autoFocus maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)}
            onFocus={(event) => event.target.select()} aria-label={t("Search products at Homebrew.no")}
            placeholder={t("Search products at Homebrew.no")}
            className="w-full rounded-lg border border-white/20 bg-zinc-950 p-3 text-base focus:border-green-400 focus:outline-none" />
        </div>
        <div className="min-h-48 overflow-y-auto border-t border-white/10" aria-busy={isSearching}>
          {found && found.results.length > 0 && (
            <ul className={`divide-y divide-white/10 ${isSearching ? "opacity-60" : ""}`}>
              {found.results.map(({ option, available }) => (
                <li key={`${option.key}-${available}`}>
                  <button type="button" disabled={!available} onClick={() => onChoose(option)}
                    className="flex min-h-12 w-full items-center gap-3 px-5 py-3 text-left enabled:hover:bg-white/10 disabled:text-white/50">
                    <span className="min-w-0 flex-1 break-words">{option.title}</span>
                    <span className="shrink-0 text-sm tabular-nums">{available ? price(option) : t("Sold out")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error
            ? <p role="alert" className="p-5 text-center text-red-200">{error}</p>
            : (
              <p role="status" className={`text-center text-sm text-white/65 ${found?.results.length && !found.more ? "" : "p-5"}`}>
                {!isLongEnough ? t("Type at least two letters.")
                  : isSearching && !found ? t("Searching…")
                    : !found?.results.length ? (isSearching ? t("Searching…") : t("No products match your search."))
                      : found.more ? t("There are more products. Type more to narrow it down.") : null}
              </p>
            )}
        </div>
      </div>
    </div>,
    document.body
  );
}
