import { NextRequest, NextResponse } from "next/server";
import { canManageBreweryProducts, getBreweryContext, hasBreweryAccess } from "@/lib/brewery/access";
import { MAX_PRODUCT_IMAGE_SIZE, PRODUCT_IMAGE_BUCKET, uploadProductImage, validateProductImage } from "@/lib/brewery/product-images";
import { isBeerKitProductCategory, validateBreweryProduct } from "@/lib/brewery/products";
import { fetchPublicFile } from "@/lib/brewery/public-fetch";
import { readShop } from "@/lib/brewery/shop-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_AT_ONCE = 5;

async function businessContext() {
  let context: Awaited<ReturnType<typeof getBreweryContext>>;
  try {
    context = await getBreweryContext();
  } catch (error) {
    if (error instanceof Error && error.message === "Authentication required") {
      return { refused: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
    }
    console.error("Could not verify access for product import", error);
    return { refused: NextResponse.json({ error: "Could not verify business access." }, { status: 500 }) };
  }
  const { account, role, serviceRole } = context;
  if (!account) return { refused: NextResponse.json({ error: "Brewery account not found." }, { status: 404 }) };
  if (!hasBreweryAccess(account)) return { refused: NextResponse.json({ error: "An active business account is required." }, { status: 403 }) };
  if (!canManageBreweryProducts(role)) {
    return { refused: NextResponse.json({ error: "Only owners, managers, and editors can manage products." }, { status: 403 }) };
  }
  return { account, serviceRole };
}

async function readBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length")) > 256 * 1024) return null;
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
}

/** Shows what is in a shop. Nothing is saved. */
export async function POST(request: NextRequest) {
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  const context = await businessContext();
  if ("refused" in context) return context.refused;
  try {
    return NextResponse.json(await readShop(body.shopUrl), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not import products." }, { status: 422 });
  }
}

async function downloadImage(url: string) {
  const file = await fetchPublicFile(url, {
    accept: "image/jpeg,image/png,image/webp",
    contentTypes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: MAX_PRODUCT_IMAGE_SIZE,
    timeoutMs: 8_000,
  });
  return validateProductImage(new File([new Uint8Array(file.body)], "product", { type: file.contentType.split(";")[0].trim().toLowerCase() }));
}

/** Adds a few chosen products. The page sends them in small groups and shows how far it has come. */
export async function PUT(request: NextRequest) {
  const body = await readBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  const { products } = body;
  if (!Array.isArray(products) || products.length < 1 || products.length > MAX_AT_ONCE) {
    return NextResponse.json({ error: "Choose between 1 and 5 products at a time." }, { status: 400 });
  }
  const context = await businessContext();
  if ("refused" in context) return context.refused;
  const { account, serviceRole } = context;

  const results = await Promise.all(products.map(async (value: unknown) => {
    const wanted = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const product = validateBreweryProduct(wanted);
    if (!product) return { status: "invalid" };
    if (account.business_type === "homebrew_shop" && !isBeerKitProductCategory(product.category)) return { status: "invalid" };
    let imagePath: string | null = null;
    let missingImage = false;
    try {
      // Checked first, so no picture is downloaded for a product that is already there.
      const { data: existing, error: lookupError } = await serviceRole
        .from("brewery_products").select("id").eq("brewery_id", account.id).eq("slug", product.slug).maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) return { status: "exists" };
      if (typeof wanted.imageUrl === "string" && wanted.imageUrl) {
        try {
          const image = await downloadImage(wanted.imageUrl);
          if (image) {
            const uploaded = await uploadProductImage(serviceRole, account.id, image);
            imagePath = uploaded.path;
            product.image_url = uploaded.url;
          }
        } catch (imageError) {
          // The product is worth more than its picture, which can be added later.
          console.error("Could not import a product picture", imageError);
          missingImage = true;
        }
      }
      const { error } = await serviceRole.from("brewery_products").insert({ ...product, brewery_id: account.id });
      if (!error) return { status: "added", missingImage };
      if (error.code !== "23505") throw error;
      if (imagePath) await serviceRole.storage.from(PRODUCT_IMAGE_BUCKET).remove([imagePath]);
      return { status: "exists" };
    } catch (error) {
      console.error("Could not import a product", error);
      if (imagePath) await serviceRole.storage.from(PRODUCT_IMAGE_BUCKET).remove([imagePath]);
      return { status: "failed" };
    }
  }));
  return NextResponse.json({ results });
}
