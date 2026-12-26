"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SHOPPING_LIST_ERROR_KEYS, translateApiError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { cartUrl, HOMEBREW_NO, MALT_PACKING, type MaltPacking, type Stock } from "@/lib/shop/catalogue";
import type { ShopMatch, ShopOption, WantedItem } from "@/lib/shop/matchProducts";
import ShopSearchDialog from "./ShopSearchDialog";

type Choice = { included: boolean; key: string; quantity: string };

// Waits until the brewer has stopped typing.
const CHECK_DELAY_MS = 600;
// Stock is checked again when they come back to the page after this long.
const CHECK_AGAIN_MS = 2 * 60_000;
const PACKING_STORAGE_KEY = "batchlogg.shop-malt-packing";
const PACKING_LABELS: Record<MaltPacking, string> = {
  crushed: "Crushed, all malts mixed in one bag",
  crushedSeparate: "Crushed, each malt in its own bag",
  whole: "Whole, all malts mixed in one bag",
  wholeSeparate: "Whole, each malt in its own bag",
};
const FIELD = "rounded-lg border border-white/20 bg-zinc-900 p-2.5 text-base focus:border-green-400 focus:outline-none sm:text-sm";

const isPacking = (value: string | null): value is MaltPacking => MALT_PACKING.some((packing) => packing === value);
const needsPacking = (option: ShopOption | undefined) => Boolean(option && !option.variants.only);

/** Shows which products in the shop fit the list, and opens the shop's cart with them. */
export default function ShopCartDialog({ items, onClose }: { items: WantedItem[]; onClose: () => void }) {
  const { t, locale } = useTranslation();
  // The list can't change while this is open.
  const [wanted] = useState(items);
  const [matches, setMatches] = useState<ShopMatch[] | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [packing, setPacking] = useState<MaltPacking | "">("");
  const [attempt, setAttempt] = useState(0);
  const [added, setAdded] = useState(false);
  /** What the shop can deliver of the lines in `key`. Null when it could not be checked. */
  const [stock, setStock] = useState<{ key: string; at: number; found: Map<string, Stock> | null } | null>(null);
  const [recheck, setRecheck] = useState(0);
  const [error, setError] = useState("");
  const [searchFor, setSearchFor] = useState<WantedItem | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(PACKING_STORAGE_KEY);
      if (isPacking(saved)) setPacking(saved);
    } catch {
      // Storage can be blocked; it is then chosen each time.
    }
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    setError("");
    fetch("/api/shopping-list/shop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: wanted }),
      signal: abort.signal,
    })
      .then(async (response) => {
        const result: { error?: string; matches?: ShopMatch[] } = await response.json();
        if (!response.ok || !result.matches) throw new Error(result.error);
        setMatches(result.matches);
        setChoices(Object.fromEntries(result.matches.flatMap(({ id, sure, options }) =>
          options.length ? [[id, { included: sure, key: options[0].key, quantity: String(options[0].quantity) }]] : [])));
      })
      .catch((loadError) => {
        if (abort.signal.aborted) return;
        console.error("Could not match the shopping list", loadError);
        const message = "Could not reach the shop. Try again in a little while.";
        setError(translateApiError((loadError as Error).message || message, t, SHOPPING_LIST_ERROR_KEYS));
      });
    return () => abort.abort();
  }, [attempt, t, wanted]);

  useEffect(() => {
    // Escape then closes the search only.
    if (searchFor) return;
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose, searchFor]);

  const closeSearch = useCallback(() => {
    setSearchFor(null);
    if (searchFor) setTimeout(() => document.getElementById(`shop-search-${searchFor.id}`)?.focus());
  }, [searchFor]);

  const price = (amount: number) =>
    new Intl.NumberFormat(locale, { style: "currency", currency: "NOK" }).format(amount);
  const change = (id: string, values: Partial<Choice>) =>
    setChoices((current) => ({ ...current, [id]: { ...current[id], ...values } }));

  /** Uses a product they searched for. What was suggested can still be chosen. */
  function chooseFound(id: string, option: ShopOption) {
    setMatches((current) => current && current.map((match) => match.id !== id ? match : {
      ...match, sure: true, soldOut: null, options: [option, ...match.options.filter((entry) => entry.key !== option.key)],
    }));
    setChoices((current) => ({ ...current, [id]: { included: true, key: option.key, quantity: String(option.quantity) } }));
    closeSearch();
  }

  const searchButton = (item: WantedItem, label: string) => !added && (
    <button type="button" id={`shop-search-${item.id}`} onClick={() => setSearchFor(item)}
      className="shrink-0 py-2 text-sm text-green-300 underline underline-offset-4">
      {label}<span className="sr-only"> {item.name}</span>
    </button>
  );

  const rows = (matches ?? []).flatMap((match) => {
    const item = wanted.find((entry) => entry.id === match.id);
    const choice = choices[match.id];
    const option = match.options.find((entry) => entry.key === choice?.key);
    if (!item || !choice || !option) return [];
    const quantity = Number(choice.quantity);
    const isWhole = Number.isInteger(quantity) && quantity >= 1 && quantity <= 999;
    const variant = option.variants.only ?? (packing ? option.variants[packing] : undefined);
    return [{ match, item, choice, option, variant, quantity: isWhole ? quantity : 0 }];
  });
  const missing = (matches ?? []).filter((match) => !match.options.length);
  const included = rows.filter((row) => row.choice.included);
  const asksPacking = rows.some((row) => needsPacking(row.option));
  const lines = included.flatMap(({ variant, quantity }) => (variant && quantity ? [{ id: variant.id, quantity }] : []));
  const linesKey = JSON.stringify(lines);
  const isChecked = stock?.key === linesKey;
  // Prices are also newer in the shop's answer.
  const priceOf = (variant: { id: string; price: number }) => stock?.found?.get(variant.id)?.price ?? variant.price;
  const total = included.reduce((sum, { variant, quantity }) => sum + (variant ? priceOf(variant) * quantity : 0), 0);

  /** How many packs this line can have, when the shop has fewer than all the lines with the product ask for. */
  function shortage(id: string, variantId: string | undefined): number | null {
    const inStock = variantId && isChecked ? stock?.found?.get(variantId)?.quantity : undefined;
    if (inStock === undefined) return null;
    const same = included.filter((row) => row.variant?.id === variantId);
    if (!same.some((row) => row.match.id === id) || same.reduce((sum, row) => sum + row.quantity, 0) <= inStock) return null;
    let left = inStock;
    for (const row of same) {
      if (row.match.id === id) return row.quantity <= left ? null : Math.max(left, 0);
      left -= row.quantity;
    }
    return null;
  }
  const isShort = included.some((row) => shortage(row.match.id, row.variant?.id) !== null);
  const isReady = lines.length > 0 && lines.length === included.length && isChecked && !isShort;

  useEffect(() => {
    if (added || linesKey === "[]") return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/shopping-list/shop/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: `{"lines":${linesKey}}`,
        signal: abort.signal,
      })
        .then(async (response) => {
          const result: { error?: string; stock?: Stock[] } = await response.json();
          if (!response.ok || !result.stock) throw new Error(result.error);
          setStock({ key: linesKey, at: Date.now(), found: new Map(result.stock.map((entry) => [entry.id, entry])) });
        })
        .catch((checkError) => {
          if (abort.signal.aborted) return;
          console.error("Could not check the shop's stock", checkError);
          setStock({ key: linesKey, at: Date.now(), found: null });
        });
    }, CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [added, linesKey, recheck]);

  useEffect(() => {
    if (!stock || added) return;
    const checkAgain = () => {
      if (document.visibilityState !== "visible" || Date.now() - stock.at < CHECK_AGAIN_MS) return;
      setStock(null);
      setRecheck((count) => count + 1);
    };
    document.addEventListener("visibilitychange", checkAgain);
    window.addEventListener("focus", checkAgain);
    return () => {
      document.removeEventListener("visibilitychange", checkAgain);
      window.removeEventListener("focus", checkAgain);
    };
  }, [added, stock]);

  function choosePacking(value: string) {
    setPacking(isPacking(value) ? value : "");
    try {
      localStorage.setItem(PACKING_STORAGE_KEY, value);
    } catch {
      // See above.
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/70 px-3 py-6 sm:px-4 sm:py-8">
      <div role="dialog" aria-modal="true" aria-labelledby="shop-cart-title" aria-busy={!matches && !error}
        className="mx-auto w-full max-w-2xl rounded-xl border border-white/15 bg-zinc-900 text-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 p-5 pb-3 sm:p-6 sm:pb-3">
          <div>
            <h2 id="shop-cart-title" className="text-xl font-bold">{t("Buy at Homebrew.no")}</h2>
            <p className="mt-1 text-sm text-white/70">{t("Check that the products are right. Then the cart opens in the shop, where you finish the order.")}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label={t("Close")}
            className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {error ? (
          <div className="p-6 pt-2 text-center">
            <p role="alert" className="text-red-200">{error}</p>
            <button type="button" onClick={() => setAttempt((count) => count + 1)}
              className="mt-4 min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 text-sm font-semibold hover:bg-white/20">
              {t("Try again")}
            </button>
          </div>
        ) : !matches ? (
          <p role="status" className="p-6 pt-2 text-center text-white/70">{t("Finding products…")}</p>
        ) : (
          <>
            {asksPacking && (
              <label className="mx-5 mb-3 block rounded-lg border border-white/10 bg-white/5 p-3 text-sm sm:mx-6">
                <span className="mb-1.5 block font-semibold">{t("How should the malt be packed?")}</span>
                <select value={packing} onChange={(event) => choosePacking(event.target.value)} className={`${FIELD} w-full`}>
                  <option value="">{t("Choose…")}</option>
                  {MALT_PACKING.map((value) => <option key={value} value={value}>{t(PACKING_LABELS[value])}</option>)}
                </select>
              </label>
            )}
            <ul className="divide-y divide-white/10 border-y border-white/10">
              {rows.map(({ match, item, choice, option, variant, quantity }) => {
                const canHave = choice.included ? shortage(match.id, variant?.id) : null;
                return (
                <li key={match.id} className="px-5 py-3 sm:px-6">
                  <div className="flex items-center gap-3">
                    <label className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={choice.included} onChange={(event) => change(match.id, { included: event.target.checked })}
                        className="h-5 w-5 shrink-0 accent-green-500" />
                      <span className="min-w-0 break-words font-medium">
                        {item.name}
                        {item.amount > 0 && <span className="font-normal text-white/65"> · {`${item.amount} ${item.unit}`.trim()}</span>}
                      </span>
                    </label>
                    {variant && quantity > 0 && <span className="shrink-0 text-sm tabular-nums">{price(priceOf(variant) * quantity)}</span>}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-8 sm:flex-nowrap">
                    <input type="number" inputMode="numeric" min="1" max="999" step="1" value={choice.quantity}
                      onChange={(event) => change(match.id, { quantity: event.target.value })}
                      aria-label={t("Number of packs of {item}").replace("{item}", () => item.name)}
                      className={`${FIELD} w-[4.5rem] text-right tabular-nums`} />
                    <span aria-hidden="true" className="hidden text-white/60 sm:inline">×</span>
                    <select value={choice.key} aria-label={t("Product for {item}").replace("{item}", () => item.name)}
                      onChange={(event) => {
                        const next = match.options.find((entry) => entry.key === event.target.value);
                        if (next) change(match.id, { key: next.key, quantity: String(next.quantity), included: true });
                      }}
                      className={`${FIELD} order-first w-full min-w-0 sm:order-none sm:w-auto sm:flex-1`}>
                      {match.options.map((entry) => <option key={entry.key} value={entry.key}>{entry.title}</option>)}
                    </select>
                    <a href={option.url} target="_blank" rel="noreferrer" className="shrink-0 py-2 text-sm text-green-300 underline underline-offset-4">
                      {t("View")}<span className="sr-only"> {option.title}</span>
                    </a>
                    {searchButton(item, t("Search"))}
                  </div>
                  {needsPacking(option) && packing && !variant ? (
                    <p className="mt-1.5 pl-8 text-sm text-amber-200">{t("Not sold with this packing.")}</p>
                  ) : choice.included && !quantity ? (
                    <p className="mt-1.5 pl-8 text-sm text-amber-200">{t("Enter a whole number from 1 to 999.")}</p>
                  ) : canHave === 0 ? (
                    <p role="status" className="mt-1.5 pl-8 text-sm text-amber-200">{t("The shop has no more of this. Choose another product or untick it.")}</p>
                  ) : canHave !== null ? (
                    <p role="status" className="mt-1.5 pl-8 text-sm text-amber-200">
                      {t("The shop only has {count} left.").replace("{count}", String(canHave))}{" "}
                      <button type="button" onClick={() => change(match.id, { quantity: String(canHave) })}
                        className="min-h-9 font-semibold underline underline-offset-4 hover:text-white">
                        {t("Change to {count}").replace("{count}", String(canHave))}
                      </button>
                    </p>
                  ) : match.soldOut ? (
                    <p className="mt-1.5 pl-8 text-sm text-amber-200">
                      {t("{product} is sold out.").replace("{product}", () => match.soldOut?.title ?? "")}
                      {!choice.included && <> {t("Tick this one if you want it instead.")}</>}
                    </p>
                  ) : !match.sure && !choice.included ? (
                    <p className="mt-1.5 pl-8 text-sm text-amber-200">{t("We are not sure about this one. Tick it if it is right.")}</p>
                  ) : null}
                </li>
                );
              })}
              {missing.map((match) => {
                const item = wanted.find((entry) => entry.id === match.id);
                if (!item) return null;
                return (
                  <li key={match.id} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium text-white/80">{item.name}</span>
                      <span className="block text-sm text-white/65">{match.soldOut ? t("Sold out") : t("Not found")}</span>
                    </span>
                    {match.soldOut && (
                      <a href={match.soldOut.url} target="_blank" rel="noreferrer" className="shrink-0 py-2 text-sm text-green-300 underline underline-offset-4">
                        {t("View")}<span className="sr-only"> {match.soldOut.title}</span>
                      </a>
                    )}
                    {searchButton(item, t("Search the shop"))}
                  </li>
                );
              })}
            </ul>
            <div className="p-5 sm:flex sm:items-center sm:justify-between sm:gap-4 sm:p-6">
              <div>
                <p className="font-semibold tabular-nums">{t("Total: {amount}").replace("{amount}", () => price(total))}</p>
                <p aria-live="polite" className="mt-0.5 text-sm text-white/65">
                  {added
                    ? t("The products are added. Make further changes in the shop's cart.")
                    : asksPacking && !packing
                      ? t("Choose how the malt is packed to continue.")
                      : isShort
                        ? t("The shop does not have enough of everything. Change the marked products to continue.")
                        : lines.length > 0 && !isChecked
                          ? t("Checking the stock…")
                          : stock?.found === null && lines.length > 0
                            ? t("The stock could not be checked. Look over the cart before you pay.")
                            : t("Without shipping. The products are added to what is already in your cart there.")}
                </p>
              </div>
              {added || isReady ? (
                // Following the first address again would add everything twice.
                <a href={added ? `${HOMEBREW_NO}/cart` : cartUrl(lines)} target="_blank" rel="noreferrer"
                  onClick={() => setTimeout(() => setAdded(true))}
                  className="mt-4 flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-green-500 bg-green-700 px-5 font-semibold hover:bg-green-600 sm:mt-0">
                  {added ? t("Open cart") : t("Add to cart")}
                </a>
              ) : (
                <button type="button" disabled
                  className="mt-4 min-h-11 w-full shrink-0 rounded-lg border border-green-500 bg-green-700 px-5 font-semibold opacity-50 sm:mt-0 sm:w-auto">
                  {t("Add to cart")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
      {searchFor && (
        <ShopSearchDialog item={searchFor} onChoose={(option) => chooseFound(searchFor.id, option)} onClose={closeSearch} />
      )}
    </div>,
    document.body
  );
}
