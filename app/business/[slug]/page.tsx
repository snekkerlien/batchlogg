import { notFound } from "next/navigation";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { hasBreweryAccess } from "@/lib/brewery/access";
import { businessTypeLabel } from "@/lib/brewery/business";
import { getMembershipRole } from "@/lib/auth/permissions";
import { isFeatureEnabled } from "@/lib/features/toggles";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import TranslatedText from "@/app/components/TranslatedText";
import ProductCardTitle from "../ProductCardTitle";
import { isBeerKitProductCategory } from "@/lib/brewery/products";
import { breweryProductCategoryLabel } from "@/lib/brewery/productCategories";

export const dynamic = "force-dynamic";

export default async function BreweryPublicPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams?: { sort?: string | string[] };
}) {
  const { supabase, serviceRole } = supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const role = await getMembershipRole(supabase, user);
  const featureEnabled = await isFeatureEnabled(supabase, "brewery-reviews");

  if (!featureEnabled && role !== "developer") notFound();

  const requestedSort = Array.isArray(searchParams?.sort)
    ? searchParams.sort[0]
    : searchParams?.sort;
  const sortBy = requestedSort === "date" || requestedSort === "rating"
    ? requestedSort
    : "name";

  const { data: brewery, error } = await serviceRole
    .from("brewery_accounts")
    .select("*")
    .eq("slug", params.slug)
    .eq("status", "approved")
    .maybeSingle();
  if (error) {
    console.error("Could not load public business page", error);
    throw new Error("Could not load business page.");
  }
  if (!brewery || !hasBreweryAccess(brewery)) notFound();

  const { data: products, error: productsError } = await serviceRole
    .from("brewery_products")
    .select("id, slug, name, category, description, product_url, image_url, style, abv, batch_size_l, ebc, ibu, package_size, price, price_currency, availability, created_at")
    .eq("brewery_id", brewery.id)
    .eq("is_published", true);
  if (productsError) {
    console.error("Could not load brewery products", productsError);
    throw new Error("Could not load brewery products.");
  }
  const productIds = (products ?? []).map((product) => product.id);
  const { data: reviews, error: reviewsError } = productIds.length
    ? await serviceRole
        .from("brewery_product_reviews")
        .select("product_id, rating")
        .in("product_id", productIds)
        .eq("status", "published")
    : { data: [], error: null };
  if (reviewsError) {
    console.error("Could not load product ratings", reviewsError);
    throw new Error("Could not load product ratings.");
  }
  const ratingSummary = new Map<string, { total: number; count: number }>();
  for (const review of reviews ?? []) {
    const summary = ratingSummary.get(review.product_id) ?? { total: 0, count: 0 };
    summary.total += review.rating;
    summary.count += 1;
    ratingSummary.set(review.product_id, summary);
  }
  const sortedProducts = [...(products ?? [])].sort((a, b) => {
    if (sortBy === "date") {
      return Date.parse(b.created_at) - Date.parse(a.created_at) ||
        a.name.localeCompare(b.name);
    }
    if (sortBy === "rating") {
      const aSummary = ratingSummary.get(a.id);
      const bSummary = ratingSummary.get(b.id);
      const aRating = aSummary ? aSummary.total / aSummary.count : -1;
      const bRating = bSummary ? bSummary.total / bSummary.count : -1;
      return bRating - aRating || a.name.localeCompare(b.name);
    }
    return a.name.localeCompare(b.name);
  });

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto max-w-5xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-9 sm:pt-16">
        <div className="absolute right-4 top-3 z-40"><MenuOverlay current="brewery" /></div>
        <div className="absolute left-4 top-3 z-40"><BackButton /></div>
        <div className="mb-8">
          {brewery.logo_url && <img src={brewery.logo_url} alt="" className="mx-auto mb-5 h-28 max-w-full rounded-xl object-contain" />}
          <PageHeading
            siteName={false}
            title={brewery.name}
            subtitle={<>{brewery.business_type === "other" && brewery.business_type_other
              ? brewery.business_type_other
              : <TranslatedText text={businessTypeLabel(brewery.business_type)} />}{brewery.location && <> · {brewery.location}</>}</>}
          />
          {brewery.description && <p className="mx-auto mt-5 max-w-3xl whitespace-pre-line text-center leading-7 text-white/75">{brewery.description}</p>}
          {brewery.website_url && <p className="mt-4 text-center"><a href={brewery.website_url} target="_blank" rel="noreferrer" className="text-green-200 underline underline-offset-4"><TranslatedText text="Visit website" /></a></p>}
        </div>
        <section aria-labelledby="brewery-products-heading">
          <h2 id="brewery-products-heading" className="mb-5 text-center text-2xl font-semibold text-green-200"><TranslatedText text="Products" /></h2>
          {sortedProducts.length > 0 && (
            <form method="get" className="mb-5 flex flex-wrap items-end justify-end gap-3">
              <label htmlFor="product-sort" className="text-sm text-white/75">
                <TranslatedText text="Sort by" />
                <select
                  id="product-sort"
                  name="sort"
                  defaultValue={sortBy}
                  className="ml-2 rounded-lg border border-white/20 bg-zinc-900 px-3 py-2 text-white"
                >
                  <option value="date"><TranslatedText text="Date · newest first" /></option>
                  <option value="name"><TranslatedText text="Name · A–Z" /></option>
                  <option value="rating"><TranslatedText text="Rating · highest first" /></option>
                </select>
              </label>
              <button
                type="submit"
                className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15"
              >
                <TranslatedText text="Apply" />
              </button>
            </form>
          )}
          {!sortedProducts.length ? <p className="text-center text-white/60"><TranslatedText text="No products have been published yet." /></p> : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sortedProducts.map((product) => {
                const summary = ratingSummary.get(product.id);
                const categoryLabel = breweryProductCategoryLabel(product.category);
                const kitSpecs = [
                  product.ebc != null ? `${Number(product.ebc).toLocaleString()} EBC` : null,
                  product.ibu != null ? `${Number(product.ibu).toLocaleString()} IBU` : null,
                ].filter(Boolean).join(" · ");
                return (
                  <li key={product.id} className="min-w-0">
                    <Link href={`/business/${brewery.slug}/${product.slug}`} className="product-card block h-full min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/5 transition hover:border-green-400/40 hover:bg-white/10">
                      {product.image_url && <img src={product.image_url} alt="" className="h-48 w-full bg-black/20 object-contain" />}
                      <div className="min-w-0 p-4">
                        <p className="text-xs uppercase tracking-wider text-green-300">{categoryLabel ? <TranslatedText text={categoryLabel} /> : product.category.replace(/-/g, " ")}</p>
                        <ProductCardTitle name={product.name} />
                        {product.price != null && product.price_currency && (
                          <p className="mt-2 text-lg font-semibold text-green-100">
                            {product.price_currency} {Number(product.price).toFixed(2)}
                            <span className="ml-2 text-xs font-normal text-white/50"><TranslatedText text="listed price" /></span>
                          </p>
                        )}
                        {product.style && <p className="mt-1 text-sm text-white/55">{product.style}</p>}
                        {product.abv != null && <p className="mt-2 text-sm text-white/70">{isBeerKitProductCategory(product.category) && <><TranslatedText text="Target" /> </>}{Number(product.abv).toFixed(1)}% ABV</p>}
                        {isBeerKitProductCategory(product.category) && product.batch_size_l != null && (
                          <p className="mt-1 text-sm text-white/60">
                            <TranslatedText text="Batch size" /> · {Number(product.batch_size_l).toLocaleString()} L
                          </p>
                        )}
                        {isBeerKitProductCategory(product.category) && kitSpecs && (
                          <p className="mt-1 text-sm text-white/60">
                            {kitSpecs}
                          </p>
                        )}
                        {summary ? (
                          <p className="mt-2 text-sm text-amber-200">
                            <span className="sr-only"><TranslatedText text="Rated" /> {(summary.total / summary.count).toFixed(1)} / 5 · {summary.count} <TranslatedText text={summary.count === 1 ? "review" : "reviews"} /></span>
                            <span aria-hidden="true">★ {(summary.total / summary.count).toFixed(1)} <span className="text-white/55">({summary.count} <TranslatedText text={summary.count === 1 ? "review" : "reviews"} />)</span></span>
                          </p>
                        ) : <p className="mt-2 text-xs text-white/45"><TranslatedText text="No reviews yet" /></p>}
                        {product.description && <p className="mt-2 line-clamp-3 text-sm leading-6 text-white/65">{product.description}</p>}
                        <span className="mt-4 inline-block text-sm font-semibold text-green-200"><TranslatedText text="Product details →" /></span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
