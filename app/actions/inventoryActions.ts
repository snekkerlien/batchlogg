"use server";

import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { revalidatePath } from "next/cache";
import {
  INVENTORY_CATEGORIES,
  INVENTORY_BOTTLE_TYPES,
  isInventorySubcategory,
  LEGACY_CATEGORY_ALIASES,
  SNUS_CATEGORIES,
} from "@/lib/inventory/categories";
import { parseNewInventoryItem } from "@/lib/inventory/newInventoryItem";

/**
 * ADD INVENTORY ITEM
 */
export async function addInventoryItem(formData: FormData, shouldRevalidate = true) {
  const { supabase } = await supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Authentication required");
  const item = parseNewInventoryItem((field) => formData.get(field));
  if (SNUS_CATEGORIES.some((value) => value === item.category)) {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("snus_is_true")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw new Error("Could not verify inventory category access");
    if (!profile?.snus_is_true) throw new Error("Forbidden inventory category");
  }

  const { data, error } = await supabase
    .from("inventory_items")
    .insert({ user_id: user.id, ...item })
    .select("id, name, amount, unit, minimum_amount, category, subcategory, alpha_acid, ebc, hop_year, bottle_type")
    .single();
  if (error) throw new Error(`Failed to add inventory item: ${error.message}`);

  if (shouldRevalidate) revalidatePath("/inventory");
  return data;
}

/**
 * UPDATE INVENTORY ITEM
 */
export async function updateInventoryItem(
  id: string,
  name: string,
  category: string,
  subcategory: string,
  newAmount: number,
  newMinimumAmount: number,
  bottleType = ""
) {
  const { supabase } = await supabaseServer();

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Authentication required");
  const selectedCategory =
    INVENTORY_CATEGORIES.find((item) => item.id === category) ??
    INVENTORY_CATEGORIES.find(
      (item) => item.id === LEGACY_CATEGORY_ALIASES[category]
    );
  const isSnusCategory = SNUS_CATEGORIES.some((value) => value === category);
  const isBottle = category === "packaging" && subcategory === "Bottles";
  if (
    !id ||
    !name.trim() ||
    (!selectedCategory && !isSnusCategory) ||
    (selectedCategory &&
      subcategory &&
      !isInventorySubcategory(selectedCategory.id, subcategory)) ||
    (!selectedCategory && subcategory) ||
    !Number.isFinite(newAmount) ||
    newAmount < 0 ||
    !Number.isFinite(newMinimumAmount) ||
    newMinimumAmount < 0 ||
    (isBottle && !INVENTORY_BOTTLE_TYPES.some((type) => type === bottleType)) ||
    (!isBottle && bottleType !== "")
  ) {
    throw new Error("Invalid inventory item");
  }

  if (isSnusCategory) {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("snus_is_true")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw new Error("Could not verify inventory category access");
    if (!profile?.snus_is_true) throw new Error("Forbidden inventory category");
  }

  const { error } = await supabase
    .from("inventory_items")
    .update({
      name: name.trim(),
      category,
      subcategory: subcategory || null,
      amount: newAmount,
      minimum_amount: newMinimumAmount,
      bottle_type: isBottle ? bottleType : null,
    })
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    throw new Error(`Failed to update inventory item: ${error.message}`);
  }

  revalidatePath("/inventory");
}

/**
 * DELETE INVENTORY ITEM
 */
export async function deleteInventoryItem(id: string) {
  const { supabase } = await supabaseServer();

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Authentication required");

  const { error } = await supabase
    .from("inventory_items")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) throw new Error(`Failed to delete inventory item: ${error.message}`);

  revalidatePath("/inventory");
}
