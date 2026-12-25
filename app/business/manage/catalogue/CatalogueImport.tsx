"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { readCatalogueFile, type ShopItem } from "@/lib/brewery/shopCatalogue";
import { isBeerKitProductCategory, isBeverageProductCategory } from "@/lib/brewery/productCategories";
import { translateBreweryProductError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

const INPUT = "w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-white";
const BUTTON = "min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 font-semibold hover:bg-white/20 disabled:opacity-50";
const MAIN_BUTTON = "min-h-11 rounded-lg border border-green-500 bg-green-700 px-5 font-semibold hover:bg-green-600 disabled:opacity-50";
const AT_ONCE = 5;
const ROWS = 60;

type Row = ShopItem & { id: number; status: "" | "exists" | "added" | "invalid" | "failed" };
/** What was found in the shop's text and is saved for this type of product. */
function foundValues(row: Row) {
  if (isBeerKitProductCategory(row.category)) return { batchSizeLiters: row.batchSizeLiters, abv: row.abv, ibu: row.ibu, ebc: row.ebc };
  return { batchSizeLiters: "", abv: isBeverageProductCategory(row.category) ? row.abv : "", ibu: "", ebc: "" };
}

function valuesText(row: Row) {
  const { batchSizeLiters, abv, ibu, ebc } = foundValues(row);
  return [batchSizeLiters && `${batchSizeLiters} L`, abv && `${abv}% ABV`, ibu && `${ibu} IBU`, ebc && `${ebc} EBC`].filter(Boolean).join(" · ");
}

type Category = readonly [value: string, label: string];

/** Finds the products in the business's own shop, and adds the chosen ones to the catalogue. */
export default function CatalogueImport({ categories, existing, onAdded, onClose }: {
  categories: readonly Category[];
  existing: { name: string; product_url?: unknown }[];
  onAdded: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLElement>(null);
  const [address, setAddress] = useState("");
  const [reading, setReading] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [shown, setShown] = useState(ROWS);
  const [currency, setCurrency] = useState("");
  const [publish, setPublish] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ added: number; missingImages: number; failed: number } | null>(null);
  const busy = reading || progress !== null;

  useEffect(() => {
    dialogRef.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, []);

  function showItems(items: ShopItem[]) {
    if (items.length === 0) throw new Error("We could not find any products at that address. Upload a product file instead.");
    const names = new Set(existing.map((product) => product.name.trim().toLocaleLowerCase()));
    const urls = new Set(existing.map((product) => product.product_url).filter(Boolean));
    setRows(items.map((item, id) => ({
      ...item,
      id,
      category: categories.some(([value]) => value === item.category) ? item.category : "",
      status: names.has(item.name.toLocaleLowerCase()) || urls.has(item.url) ? "exists" : "",
    })));
    setChosen(new Set());
    setResult(null);
  }

  async function read(load: () => Promise<ShopItem[]>) {
    setReading(true);
    setError("");
    try {
      showItems(await load());
    } catch (readError) {
      console.error("Could not read products to import", readError);
      setError(readError instanceof Error ? readError.message : "Could not import products.");
    } finally {
      setReading(false);
    }
  }

  const readShop = () => read(async () => {
    const response = await fetch("/api/brewery/products/import", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shopUrl: address }),
    });
    const data: { items?: ShopItem[]; error?: string } = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error ?? "Could not import products.");
    return data.items ?? [];
  });

  const readFile = (file: File) => read(async () => {
    if (file.size > 20 * 1024 * 1024) throw new Error("The file is too large. Export fewer products at a time.");
    const content = await file.text();
    try {
      return readCatalogueFile(content);
    } catch (fileError) {
      if (fileError instanceof Error && fileError.message === "The file has no column with product names.") throw fileError;
      console.error("Could not read the product file", fileError);
      throw new Error("The file could not be read. Save it as CSV and try again.");
    }
  });

  const query = search.trim().toLocaleLowerCase();
  // Products already in the catalogue are not listed, also right after they are added.
  const listed = (rows ?? []).filter((row) => row.status !== "exists" && row.status !== "added");
  const hidden = (rows?.length ?? 0) - listed.length;
  const types = [...new Set(listed.map((row) => row.type).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const chosenType = types.includes(type) ? type : "";
  const matching = listed.filter((row) =>
    (!chosenType || row.type === chosenType) && (!query || `${row.name} ${row.type}`.toLocaleLowerCase().includes(query)));
  const available = matching.filter((row) => !row.status);
  const allChosen = available.length > 0 && available.every((row) => chosen.has(row.id));
  const picked = (rows ?? []).filter((row) => chosen.has(row.id));
  const withoutCategory = picked.filter((row) => !row.category).length;
  const needsCurrency = picked.some((row) => row.price && !row.currency);

  function change(ids: number[], changes: Partial<Row>) {
    const wanted = new Set(ids);
    setRows((current) => current?.map((row) => (wanted.has(row.id) ? { ...row, ...changes } : row)) ?? null);
  }

  function choose(ids: number[], on: boolean) {
    setChosen((current) => {
      const next = new Set(current);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }

  async function addChosen() {
    setError("");
    setResult(null);
    setProgress({ done: 0, total: picked.length });
    const total = { added: 0, missingImages: 0, failed: 0 };
    try {
      for (let start = 0; start < picked.length; start += AT_ONCE) {
        const group = picked.slice(start, start + AT_ONCE);
        const response = await fetch("/api/brewery/products/import", {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            products: group.map((row) => {
              const priceCurrency = row.currency || currency;
              return {
                name: row.name, category: row.category, description: row.description, productUrl: row.url, imageUrl: row.imageUrl,
                style: row.type, packageSize: "",
                ...foundValues(row),
                price: priceCurrency ? row.price : "", priceCurrency: row.price ? priceCurrency : "", isPublished: publish,
              };
            }),
          }),
        });
        const data: { results?: { status: Row["status"]; missingImage?: boolean }[]; error?: string } = await response.json().catch(() => ({}));
        if (!response.ok || !data.results) throw new Error(data.error ?? "Could not import products.");
        data.results.forEach((saved, index) => {
          if (saved.status === "added") total.added++;
          else if (saved.status !== "exists") total.failed++;
          if (saved.missingImage) total.missingImages++;
          change([group[index].id], { status: saved.status });
        });
        choose(group.map((row) => row.id), false);
        setProgress({ done: start + group.length, total: picked.length });
      }
    } catch (addError) {
      console.error("Could not import products", addError);
      setError(addError instanceof Error ? addError.message : "Could not import products.");
    } finally {
      setProgress(null);
      setResult(total);
      if (total.added > 0) await onAdded().catch((loadError) => console.error("Could not reload the catalogue", loadError));
    }
  }


  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 text-white backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy && !rows) onClose(); }}>
      <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="catalogue-import-title"
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}
        className={`flex max-h-full w-full flex-col rounded-2xl border border-white/10 bg-zinc-900 shadow-2xl focus:outline-none ${rows ? "max-w-4xl" : "max-w-xl"}`}>
        <header className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
          <div>
            <h2 id="catalogue-import-title" className="text-xl font-semibold text-green-200">{t("Import from your shop")}</h2>
            <p className="mt-1 text-sm text-white/60">
              {rows ? t("Choose what to show in your catalogue.") : t("Find the products you already have, and choose which ones to add.")}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("Close")} className="-mr-1 -mt-1 rounded p-2 text-xl leading-none text-white/60 hover:text-white disabled:opacity-40">×</button>
        </header>

        {!rows ? (
          <div className="space-y-6 overflow-y-auto p-5">
            <form onSubmit={(event) => { event.preventDefault(); void readShop(); }}>
              <label htmlFor="shop-address" className="font-semibold">Shopify {t("or")} WooCommerce</label>
              <p className="mb-3 mt-1 text-sm text-white/60">{t("Write the address of your shop. We only read what everyone can see there, so you don’t need a password or key.")}</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input id="shop-address" inputMode="url" autoComplete="url" placeholder="shop.example.com" value={address} disabled={busy}
                  onChange={(event) => setAddress(event.target.value)} className={INPUT} />
                <button disabled={busy || !address.trim()} className={`${MAIN_BUTTON} shrink-0`}>{reading ? t("Finding products…") : t("Find products")}</button>
              </div>
            </form>
            <div className="border-t border-white/10 pt-5">
              <p className="font-semibold">{t("Another shop system")}</p>
              <p className="mb-3 mt-1 text-sm text-white/60">{t("Export your products as a CSV file and upload it here. It needs a header row with at least the product name.")}</p>
              <label className={`${BUTTON} inline-flex cursor-pointer items-center`}>
                {t("Choose a CSV file")}
                <input type="file" accept=".csv,.tsv,.txt,text/csv" disabled={busy} className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void readFile(file);
                  }} />
              </label>
            </div>
            {error && <p role="alert" className="rounded-lg border border-amber-300/30 bg-amber-300/10 p-3 text-sm text-amber-100">{translateBreweryProductError(error, t)}</p>}
          </div>
        ) : (
          <>
            <div className="grid gap-2 border-b border-white/10 p-4 sm:grid-cols-[1fr_16rem]">
              <input type="search" aria-label={t("Search products")} placeholder={t("Search products")} value={search} onChange={(event) => { setSearch(event.target.value); setShown(ROWS); }} className={INPUT} />
              <select aria-label={t("Type")} value={chosenType} onChange={(event) => { setType(event.target.value); setShown(ROWS); }} className={`${INPUT} bg-zinc-900`}>
                <option value="">{t("All types")}</option>
                {types.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" checked={allChosen} disabled={busy || available.length === 0} onChange={() => choose(available.map((row) => row.id), !allChosen)} className="h-5 w-5 accent-green-500" />
                {t("Choose all {count}").replace("{count}", String(available.length))}
              </label>
              {picked.length > 1 && (
                <select aria-label={t("Category for all chosen")} value="" disabled={busy} onChange={(event) => change(picked.map((row) => row.id), { category: event.target.value })} className={`${INPUT} bg-zinc-900`}>
                  <option value="">{t("Category for all chosen")}</option>
                  {categories.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
              )}
            </div>

            <ul className="min-h-0 flex-1 divide-y divide-white/10 overflow-y-auto px-4">
              {matching.slice(0, shown).map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 sm:flex-nowrap">
                  <label className={`flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-0 ${row.status ? "opacity-60" : "cursor-pointer"}`}>
                    <input type="checkbox" checked={chosen.has(row.id)} disabled={busy || Boolean(row.status)} onChange={(event) => choose([row.id], event.target.checked)} className="h-5 w-5 shrink-0 accent-green-500" />
                    {row.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- straight from the shop, and only until it is imported
                      <img src={row.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain" />
                    ) : <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg bg-white/5" />}
                    <span className="min-w-0">
                      <span className="line-clamp-2 break-words font-medium leading-snug">{row.name}</span>
                      <span className="block truncate text-sm text-white/60">
                        {[row.price && `${row.currency || currency} ${row.price}`.trim(), row.type].filter(Boolean).join(" · ")}
                      </span>
                      {valuesText(row) && <span className="block truncate text-sm text-green-200/80">{valuesText(row)}</span>}
                    </span>
                  </label>
                  {row.status ? (
                    <span className="text-sm text-amber-200">{row.status === "invalid" ? t("Check this product and add it by hand") : t("Could not be added")}</span>
                  ) : (
                    <select aria-label={`${t("Category")}: ${row.name}`} value={row.category} disabled={busy} onChange={(event) => change([row.id], { category: event.target.value })}
                      className={`w-full rounded-lg border bg-zinc-900 px-2 py-2 text-sm sm:w-48 ${chosen.has(row.id) && !row.category ? "border-amber-300/60" : "border-white/15"}`}>
                      <option value="">{t("Choose a category")}</option>
                      {categories.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                    </select>
                  )}
                </li>
              ))}
              {matching.length === 0 && <li className="py-8 text-center text-sm text-white/60">{listed.length === 0 ? t("All the products are already in your catalogue.") : t("No products match your search.")}</li>}
              {matching.length > shown && (
                <li className="py-4 text-center"><button type="button" onClick={() => setShown(shown + ROWS)} className={BUTTON}>{t("Show more")}</button></li>
              )}
            </ul>

            <footer className="space-y-3 border-t border-white/10 p-4">
              {hidden > 0 && listed.length > 0 && <p className="text-sm text-white/60">{t("Hidden because they are already in your catalogue: {count}").replace("{count}", String(hidden))}</p>}
              {error && <p role="alert" className="text-sm text-amber-200">{translateBreweryProductError(error, t)}</p>}
              {result && (
                <p role="status" className="text-sm text-green-200">
                  {t("{count} products added.").replace("{count}", String(result.added))}
                  {result.missingImages > 0 && ` ${t("{count} came without a picture, which you can add later.").replace("{count}", String(result.missingImages))}`}
                  {result.failed > 0 && <span className="text-amber-200"> {t("{count} could not be added.").replace("{count}", String(result.failed))}</span>}
                </p>
              )}
              {progress && (
                <div>
                  <p role="status" className="mb-1.5 text-sm text-white/70">{t("Adding {done} of {total}…").replace("{done}", String(progress.done)).replace("{total}", String(progress.total))}</p>
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-green-500 transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
                </div>
              )}
              {needsCurrency && (
                <label className="flex flex-wrap items-center gap-3 text-sm">
                  {t("The shop doesn’t say which currency it uses:")}
                  <input value={currency} maxLength={3} placeholder="NOK" disabled={busy} onChange={(event) => setCurrency(event.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} className={`${INPUT} !w-24`} />
                </label>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input type="checkbox" checked={publish} disabled={busy} onChange={(event) => setPublish(event.target.checked)} className="h-5 w-5 accent-green-500" />
                  {t("Show them on your business page right away")}
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => { setRows(null); setError(""); setSearch(""); setType(""); }} className={BUTTON}>{t("Back")}</button>
                  <button type="button" disabled={busy || picked.length === 0 || withoutCategory > 0 || (needsCurrency && currency.length !== 3)} onClick={() => void addChosen()} className={MAIN_BUTTON}>
                    {t("Add {count} products").replace("{count}", String(picked.length))}
                  </button>
                </div>
              </div>
              {withoutCategory > 0 && <p className="text-right text-sm text-amber-200">{t("{count} of the chosen products need a category.").replace("{count}", String(withoutCategory))}</p>}
            </footer>
          </>
        )}
      </section>
    </div>,
    document.body
  );
}
