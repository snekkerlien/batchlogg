import { NextRequest, NextResponse } from "next/server";
import {
  getBreweryContext,
  hasBreweryAccess,
  canManageBreweryProducts,
} from "@/lib/brewery/access";
import {
  isBeerKitProductCategory,
  validateBreweryProduct,
} from "@/lib/brewery/products";
import { readProductRequest } from "@/lib/brewery/product-request";
import {
  getOwnedProductImagePath,
  PRODUCT_IMAGE_BUCKET,
  ProductImageProcessingError,
  uploadProductImage,
  validateProductImage,
} from "@/lib/brewery/product-images";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DELETED_PRODUCTS = 100;

export async function POST(request: NextRequest) {
  const requestData = await readProductRequest(request);
  if ("error" in requestData) {
    return NextResponse.json({ error: requestData.error }, { status: 400 });
  }
  const product = validateBreweryProduct(requestData.body);
  if (!product) return NextResponse.json({ error: "Check the product details and try again." }, { status: 400 });
  let image: File | null;
  try {
    image = await validateProductImage(requestData.image);
  } catch (validationError) {
    return NextResponse.json({
      error: validationError instanceof Error ? validationError.message : "Invalid product image.",
    }, { status: 400 });
  }

  let uploadedPath: string | null = null;
  let serviceRole: Awaited<ReturnType<typeof getBreweryContext>>["serviceRole"] | null = null;
  try {
    const context = await getBreweryContext();
    const { account, role } = context;
    serviceRole = context.serviceRole;
    if (!account) return NextResponse.json({ error: "Brewery account not found." }, { status: 404 });
    if (!hasBreweryAccess(account)) return NextResponse.json({ error: "An active business account is required." }, { status: 403 });
    if (!canManageBreweryProducts(role)) return NextResponse.json({ error: "Only owners, managers, and editors can manage products." }, { status: 403 });
    if (account.business_type === "homebrew_shop" && !isBeerKitProductCategory(product.category)) {
      return NextResponse.json(
        { error: "Homebrew shops can only list beer kits." },
        { status: 400 }
      );
    }

    if (image) {
      const uploadedImage = await uploadProductImage(serviceRole, account.id, image);
      uploadedPath = uploadedImage.path;
      product.image_url = uploadedImage.url;
    }

    const { data, error } = await serviceRole
      .from("brewery_products")
      .insert({ ...product, brewery_id: account.id })
      .select("id, slug, name, category, description, product_url, image_url, style, abv, batch_size_l, ebc, ibu, package_size, price, price_currency, availability, details, is_published")
      .single();
    if (error?.code === "23505") {
      if (uploadedPath) {
        const { error: cleanupError } = await serviceRole.storage
          .from("business-product-images")
          .remove([uploadedPath]);
        if (cleanupError) console.error("Could not clean up duplicate product image", cleanupError);
      }
      return NextResponse.json({ error: "A product with that name or URL already exists for your brewery." }, { status: 409 });
    }
    if (error) throw error;
    return NextResponse.json({ product: data }, { status: 201 });
  } catch (error) {
    if (uploadedPath && serviceRole) {
      const { error: cleanupError } = await serviceRole.storage
        .from("business-product-images")
        .remove([uploadedPath]);
      if (cleanupError) console.error("Could not clean up incomplete product image upload", cleanupError);
    }
    console.error("Could not add brewery product", error);
    const unauthorized = error instanceof Error && error.message === "Authentication required";
    const imageProcessingError = error instanceof ProductImageProcessingError;
    return NextResponse.json(
      {
        error: unauthorized
          ? error.message
          : imageProcessingError
            ? error.message
            : "Could not add product.",
      },
      { status: unauthorized ? 401 : imageProcessingError ? 400 : 500 }
    );
  }
}

/** Deletes one or more products, with their pictures. */
export async function DELETE(request: NextRequest) {
  const body: { ids?: unknown } | null = await request.json().catch(() => null);
  const ids = body?.ids;
  if (
    !Array.isArray(ids) || ids.length === 0 || ids.length > MAX_DELETED_PRODUCTS ||
    !ids.every((id) => typeof id === "string" && UUID_PATTERN.test(id))
  ) return NextResponse.json({ error: "Invalid product ID." }, { status: 400 });
  try {
    const { account, serviceRole, role } = await getBreweryContext();
    if (!account) return NextResponse.json({ error: "Brewery account not found." }, { status: 404 });
    if (!hasBreweryAccess(account)) return NextResponse.json({ error: "An active business account is required." }, { status: 403 });
    if (!canManageBreweryProducts(role)) return NextResponse.json({ error: "Only owners, managers, and editors can manage products." }, { status: 403 });
    const { data: deleted, error } = await serviceRole
      .from("brewery_products")
      .delete()
      .in("id", ids)
      .eq("brewery_id", account.id)
      .select("id, image_url");
    if (error) throw error;
    if (deleted.length === 0) return NextResponse.json({ error: "Product not found." }, { status: 404 });
    const images = deleted
      .map((product) => getOwnedProductImagePath(product.image_url, account.id))
      .filter((path): path is string => path !== null);
    if (images.length) {
      const { error: cleanupError } = await serviceRole.storage.from(PRODUCT_IMAGE_BUCKET).remove(images);
      if (cleanupError) console.error("Could not clean up deleted product images", cleanupError);
    }
    return NextResponse.json({ deleted: deleted.length });
  } catch (error) {
    console.error("Could not delete brewery products", error);
    const unauthorized = error instanceof Error && error.message === "Authentication required";
    return NextResponse.json({ error: unauthorized ? error.message : "Could not delete product." }, { status: unauthorized ? 401 : 500 });
  }
}
