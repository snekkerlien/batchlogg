import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { premiumGateResponse } from "@/lib/auth/plan";
import { getInventoryItemCategory, INVENTORY_CATEGORIES, isInventorySubcategory, SNUS_CATEGORIES } from "@/lib/inventory/categories";
import { parseNewInventoryItem } from "@/lib/inventory/newInventoryItem";
import { canCombineShoppingItems, combineDetails, combineRecipeIds, roundAmount } from "@/lib/inventory/shoppingList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ITEM_COLUMNS =
  "id, recipe_id, recipe_ids, name, amount, unit, category, subcategory, alpha_acid, hop_year, ebc, is_checked, inventory_item_id, inventory_amount, inventory_unit, created_at, updated_at";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Null when it is not filled in, and NaN when it is not valid. */
function readNumber(value: unknown, isValid: (number: number) => boolean) {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return isValid(number) ? number : NaN;
}

function validateItem(value: unknown) {
  if (!isRecord(value)) return null;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const amount = Number(value.amount);
  const unit = typeof value.unit === "string" ? value.unit.trim() : "";
  const recipeId = value.recipe_id;
  const recipeIds: unknown = value.recipe_ids ?? [];
  const category = value.category || null;
  const subcategory = value.subcategory || null;
  const details = {
    alpha_acid: category === "hops" ? readNumber(value.alpha_acid, (alpha) => alpha > 0 && alpha <= 100) : null,
    hop_year: category === "hops" ? readNumber(value.hop_year, (year) => Number.isInteger(year) && year >= 1900 && year <= 2200) : null,
    ebc: category === "malts" ? readNumber(value.ebc, (ebc) => ebc >= 0 && ebc <= 10_000) : null,
  };
  if (
    !name ||
    name.length > 200 ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    amount > 1_000_000 ||
    unit.length > 32 ||
    (recipeId !== null && recipeId !== undefined &&
      (typeof recipeId !== "string" || !UUID_PATTERN.test(recipeId))) ||
    (category !== null && !INVENTORY_CATEGORIES.some((entry) => entry.id === category)) ||
    (subcategory !== null &&
      (typeof category !== "string" || typeof subcategory !== "string" || !isInventorySubcategory(category, subcategory))) ||
    Object.values(details).some((detail) => Number.isNaN(detail)) ||
    !Array.isArray(recipeIds) ||
    recipeIds.length > 100 ||
    !recipeIds.every((entry): entry is string => typeof entry === "string" && UUID_PATTERN.test(entry))
  ) {
    return null;
  }
  const recipe_id = typeof recipeId === "string" ? recipeId : null;
  return {
    name,
    amount,
    unit,
    recipe_id,
    recipe_ids: combineRecipeIds([{ recipe_id, recipe_ids: recipeIds }]),
    category: category as string | null,
    subcategory: subcategory as string | null,
    ...details,
    is_checked: value.is_checked === true,
  };
}

async function getAuthenticatedUser() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return { user, error };
}

type InventoryAddition = { p_amount: number; p_inventory_item_id?: string; p_new_item?: Record<string, unknown> };

/** Reads where a bought item goes in the inventory. Throws a message for the user when it is not valid. */
function readInventoryAddition(value: unknown): InventoryAddition | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || typeof value.amount !== "number" || !(value.amount > 0) || value.amount > 1_000_000) {
    throw new Error("Enter a valid item amount");
  }
  if (typeof value.itemId === "string" && UUID_PATTERN.test(value.itemId)) {
    return { p_amount: value.amount, p_inventory_item_id: value.itemId };
  }
  const item = isRecord(value.newItem) ? value.newItem : {};
  const parsed = parseNewInventoryItem((field) =>
    field === "amount" ? value.amount : field === "minimum_amount" ? 0 : item[field]);
  if (parsed.name.length > 200 || parsed.unit.length > 32 || isSnusCategory(parsed.category)) {
    throw new Error("Invalid inventory item");
  }
  return { p_amount: value.amount, p_new_item: parsed };
}

function isSnusCategory(category: string) {
  return SNUS_CATEGORIES.some((value) => value === category);
}

/** Checks an item off or unchecks it, together with what that adds to or takes from the inventory. */
async function setChecked(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string,
  id: string,
  checked: boolean,
  addition: InventoryAddition | null
) {
  const { data, error } = await serviceRole.rpc("set_shopping_item_checked", {
    p_item_id: id,
    p_user_id: userId,
    p_checked: checked,
    ...addition,
  });
  if (!error) return NextResponse.json({ success: true, item: data });
  if (error.message.includes("INVENTORY_ITEM_NOT_FOUND")) {
    return NextResponse.json({ error: "Inventory item not found" }, { status: 404 });
  }
  if (error.message.includes("ITEM_NOT_FOUND")) {
    return NextResponse.json({ error: "Shopping-list item not found" }, { status: 404 });
  }
  console.error("Could not check a shopping-list item", error);
  return NextResponse.json({ error: "Could not update shopping-list item" }, { status: 500 });
}

export async function GET() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;

  const { data, error } = await serviceRole
    .from("shopping_list_items")
    .select(ITEM_COLUMNS)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("Could not load shopping list", error);
    return NextResponse.json({ error: "Could not load shopping list" }, { status: 500 });
  }
  return NextResponse.json({
    // Kegs, for example, have moved to another category since some items were saved.
    items: (data ?? []).map((item) => item.category
      ? { ...item, ...getInventoryItemCategory(item.category, item.subcategory) }
      : item),
  });
}

export async function POST(request: NextRequest) {
  const { user, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const sourceItems = isRecord(body) && Array.isArray(body.items) ? body.items : [body];
  if (sourceItems.length === 0 || sourceItems.length > 100) {
    return NextResponse.json({ error: "Add between 1 and 100 shopping-list items" }, { status: 400 });
  }
  const items = sourceItems.map(validateItem);
  if (items.some((item) => item === null)) {
    return NextResponse.json({ error: "One or more shopping-list items are invalid" }, { status: 400 });
  }

  const { serviceRole } = supabaseServer();
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;
  const validItems = items.filter(
    (item): item is NonNullable<typeof item> => item !== null
  );
  const recipeIds = [...new Set(validItems.flatMap((item) => item.recipe_ids))];
  if (recipeIds.length > 0) {
    const { data: ownedRecipes, error: recipesError } = await serviceRole
      .from("recipes")
      .select("id")
      .eq("user_id", user.id)
      .in("id", recipeIds);
    if (recipesError) {
      console.error("Could not verify shopping-list recipe ownership", recipesError);
      return NextResponse.json({ error: "Could not verify recipe ownership" }, { status: 500 });
    }
    if ((ownedRecipes ?? []).length !== recipeIds.length) {
      return NextResponse.json({ error: "One or more recipes are unavailable" }, { status: 404 });
    }
  }

  const { data: existingItems, error: existingItemsError } = await serviceRole
    .from("shopping_list_items")
    .select(ITEM_COLUMNS)
    .eq("user_id", user.id)
    .eq("is_checked", false)
    .order("created_at", { ascending: true });
  if (existingItemsError) {
    console.error("Could not check for matching shopping-list items", existingItemsError);
    return NextResponse.json({ error: "Could not add shopping-list items" }, { status: 500 });
  }

  const workingItems = [...(existingItems ?? [])];
  const changedItems = [];
  const deletedIds: string[] = [];

  for (const item of validItems) {
    const matchingItems = workingItems.filter((existing) => canCombineShoppingItems(existing, item));

    if (matchingItems.length > 0) {
      const primary = matchingItems[0];
      const amount = roundAmount(
        matchingItems.reduce((total, existing) => total + Number(existing.amount), item.amount)
      );
      if (!Number.isFinite(amount) || amount > 1_000_000) {
        return NextResponse.json(
          { error: "Combined shopping-list quantity cannot exceed 1,000,000" },
          { status: 400 }
        );
      }

      const { data: updatedItem, error: updateError } = await serviceRole
        .from("shopping_list_items")
        .update({ amount, ...combineDetails([...matchingItems, item]), updated_at: new Date().toISOString() })
        .eq("id", primary.id)
        .eq("user_id", user.id)
        .select(ITEM_COLUMNS)
        .single();
      if (updateError) {
        console.error("Could not combine shopping-list items", updateError);
        return NextResponse.json({ error: "Could not add shopping-list items" }, { status: 500 });
      }

      const duplicateIds = matchingItems.slice(1).map((existing) => existing.id);
      if (duplicateIds.length > 0) {
        const { error: deleteError } = await serviceRole
          .from("shopping_list_items")
          .delete()
          .eq("user_id", user.id)
          .in("id", duplicateIds);
        if (deleteError) {
          console.error("Could not remove duplicate shopping-list items", deleteError);
          return NextResponse.json({ error: "Could not add shopping-list items" }, { status: 500 });
        }
        deletedIds.push(...duplicateIds);
      }

      for (const existing of matchingItems) {
        const index = workingItems.findIndex((entry) => entry.id === existing.id);
        if (index !== -1) workingItems.splice(index, 1);
      }
      workingItems.push(updatedItem);
      changedItems.push(updatedItem);
      continue;
    }

    const { data: insertedItem, error: insertError } = await serviceRole
      .from("shopping_list_items")
      .insert({ ...item, user_id: user.id })
      .select(ITEM_COLUMNS)
      .single();
    if (insertError) {
      console.error("Could not add shopping-list items", insertError);
      return NextResponse.json({ error: "Could not add shopping-list items" }, { status: 500 });
    }
    workingItems.push(insertedItem);
    changedItems.push(insertedItem);
  }

  return NextResponse.json({ items: changedItems, deleted_ids: deletedIds }, { status: 201 });
}

/** Brings back an item that was just removed, together with its link to the inventory. */
export async function PUT(request: NextRequest) {
  const { user, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const removed = isRecord(body) && isRecord(body.item) ? body.item : {};
  const item = validateItem(removed);
  if (!item || typeof removed.id !== "string" || !UUID_PATTERN.test(removed.id)) {
    return NextResponse.json({ error: "One or more shopping-list items are invalid" }, { status: 400 });
  }

  const { serviceRole } = supabaseServer();
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;

  const amount = Number(removed.inventory_amount);
  const inventoryId = item.is_checked && typeof removed.inventory_item_id === "string" &&
    UUID_PATTERN.test(removed.inventory_item_id) && amount > 0 && amount <= 1_000_000
    ? removed.inventory_item_id
    : null;
  // Both may have been deleted since, and neither may belong to someone else.
  const [recipes, stock] = await Promise.all([
    item.recipe_ids.length
      ? serviceRole.from("recipes").select("id").eq("user_id", user.id).in("id", item.recipe_ids)
      : { data: [], error: null },
    inventoryId
      ? serviceRole.from("inventory_items").select("id, unit").eq("user_id", user.id).in("id", [inventoryId])
      : { data: [], error: null },
  ]);
  const owned = new Set((recipes.data ?? []).map((recipe) => recipe.id));
  const stockItem = stock.data?.[0];
  const createdAt = typeof removed.created_at === "string" ? new Date(removed.created_at) : null;
  const { data, error } = recipes.error || stock.error
    ? { data: null, error: recipes.error ?? stock.error }
    : await serviceRole
      .from("shopping_list_items")
      .insert({
        ...item,
        id: removed.id,
        user_id: user.id,
        recipe_id: item.recipe_id && owned.has(item.recipe_id) ? item.recipe_id : null,
        recipe_ids: item.recipe_ids.filter((id) => owned.has(id)),
        ...(createdAt && createdAt.getTime() <= Date.now() ? { created_at: createdAt.toISOString() } : {}),
        ...(stockItem ? {
          inventory_item_id: stockItem.id,
          inventory_amount: amount,
          inventory_unit: stockItem.unit,
          inventory_created: removed.inventory_created === true,
        } : {}),
      })
      .select(ITEM_COLUMNS)
      .single();
  if (error) {
    console.error("Could not bring back a shopping-list item", error);
    return NextResponse.json({ error: "Could not add shopping-list items" }, { status: 500 });
  }
  return NextResponse.json({ item: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const { user, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (!isRecord(body) || typeof body.id !== "string" || !UUID_PATTERN.test(body.id)) {
    return NextResponse.json({ error: "A valid shopping-list item ID is required" }, { status: 400 });
  }

  if (typeof body.is_checked === "boolean") {
    let addition: InventoryAddition | null;
    try {
      addition = body.is_checked ? readInventoryAddition(body.inventory) : null;
    } catch (error) {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }
    const { serviceRole } = supabaseServer();
    const accessDenied = await premiumGateResponse(serviceRole, user.id);
    if (accessDenied) return accessDenied;
    return setChecked(serviceRole, user.id, body.id, body.is_checked, addition);
  }

  const update: Record<string, string | number | boolean> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (!name || name.length > 200) {
      return NextResponse.json({ error: "Enter an item name up to 200 characters" }, { status: 400 });
    }
    update.name = name;
  }
  if (body.amount !== undefined) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) {
      return NextResponse.json({ error: "Enter a valid item amount" }, { status: 400 });
    }
    update.amount = amount;
  }
  if (typeof body.unit === "string") {
    const unit = body.unit.trim();
    if (unit.length > 32) {
      return NextResponse.json({ error: "Item units must be 32 characters or fewer" }, { status: 400 });
    }
    update.unit = unit;
  }
  if (Object.keys(update).length === 1) {
    return NextResponse.json({ error: "No item changes provided" }, { status: 400 });
  }

  const { serviceRole } = supabaseServer();
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;
  const { data, error } = await serviceRole
    .from("shopping_list_items")
    .update(update)
    .eq("id", body.id)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not update shopping-list item", error);
    return NextResponse.json({ error: "Could not update shopping-list item" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Shopping-list item not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function DELETE(request: NextRequest) {
  const { user, error: authError } = await getAuthenticatedUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { serviceRole } = supabaseServer();
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;
  const id = request.nextUrl.searchParams.get("id");
  if (id === null) {
    const { error } = await serviceRole
      .from("shopping_list_items")
      .delete()
      .eq("user_id", user.id);
    if (error) {
      console.error("Could not clear shopping list", error);
      return NextResponse.json({ error: "Could not clear shopping list" }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  }
  if (!UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "A valid shopping-list item ID is required" }, { status: 400 });
  }
  const { data, error } = await serviceRole
    .from("shopping_list_items")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .select(`${ITEM_COLUMNS}, inventory_created`)
    .maybeSingle();
  if (error) {
    console.error("Could not remove shopping-list item", error);
    return NextResponse.json({ error: "Could not remove shopping-list item" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Shopping-list item not found" }, { status: 404 });
  return NextResponse.json({ success: true, item: data });
}
