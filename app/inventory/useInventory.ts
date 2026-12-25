"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
} from "@/app/actions/inventoryActions";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { withReservations } from "@/lib/inventory/loadReservations";
import { loadAllRows } from "@/lib/supabase/loadAllRows";
import { loadProfile as loadOwnProfile } from "@/lib/auth/ownProfile";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { useTranslation } from "@/lib/i18n/useTranslation";

const snusCategories = ["snus", "snusessens"];

export function useInventory() {
  const { t } = useTranslation();
  const { user } = useAuthContext();
  const userId = user?.id;
  const [remembered] = useState(() => recallPage<{ allItems: any[]; profile: any }>(userId, "inventory"));
  const [allItems, setAllItems] = useState<any[]>(remembered?.allItems ?? []);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [profile, setProfile] = useState<any>(remembered?.profile ?? null);
  const [profileLoaded, setProfileLoaded] = useState(Boolean(remembered));
  // Once something is on the screen, it stays there while the newest version is loaded.
  const [shown, setShown] = useState(Boolean(remembered));
  const [profileAttempt, setProfileAttempt] = useState(0);

  const loadItems = useCallback(async () => {
    setItemsLoading(true);
    setLoadError("");
    try {
      const rows: any[] = await loadAllRows((from, to) =>
        supabaseBrowser
          .from("inventory_items")
          .select("*")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to)
      );
      setAllItems(rows.length ? await withReservations(supabaseBrowser, rows[0].user_id, rows) : rows);
    } catch (error) {
      console.error("Could not load inventory items", error);
      setLoadError(t("Inventory could not be loaded. Please try again."));
    } finally {
      setItemsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    let active = true;
    setLoadError("");

    async function loadProfile() {
      try {
      const {
        data: { session },
        error: sessionError,
      } = await supabaseBrowser.auth.getSession();

      if (sessionError) throw sessionError;

      if (!session) {
        if (active) {
          setProfile(null);
          setProfileLoaded(true);
        }
        return;
      }

        const profileData = await loadOwnProfile(session);
        if (!profileData) throw new Error("Profile request failed (404)");
        if (active) {
          setProfile(profileData);
          setProfileLoaded(true);
        }
      } catch (error) {
        console.error("Could not load inventory profile", error);
        if (active) {
          setLoadError(t("Inventory profile could not be loaded. Please try again."));
        }
      }
    }

    loadProfile();
    return () => {
      active = false;
    };
  }, [profileAttempt, t]);

  useEffect(() => {
    void loadItems();
  }, [profileAttempt, loadItems]);

  const items = useMemo(
    () => profile?.snus_is_true === true
      ? allItems
      : allItems.filter((item) => !snusCategories.includes(item.category)),
    [allItems, profile]
  );
  const loading = !loadError && !shown && (itemsLoading || !profileLoaded);

  useEffect(() => {
    if (itemsLoading || !profileLoaded || loadError) return;
    setShown(true);
    rememberPage(userId, "inventory", { allItems, profile });
  }, [itemsLoading, profileLoaded, loadError, userId, allItems, profile]);

  const addItem = useCallback(async (formData: FormData) => {
    await addInventoryItem(formData);
    await loadItems();
  }, [loadItems]);

  const updateItem = useCallback(async (
    id: string,
    name: string,
    category: string,
    subcategory: string,
    amount: number,
    minimumAmount: number,
    bottleType: string
  ) => {
    await updateInventoryItem(id, name, category, subcategory, amount, minimumAmount, bottleType);
    await loadItems();
  }, [loadItems]);

  const deleteItem = useCallback(async (id: string) => {
    await deleteInventoryItem(id);
    await loadItems();
  }, [loadItems]);
  const reloadItems = useCallback(() => {
    setProfileAttempt((attempt) => attempt + 1);
  }, []);

  return {
    items,
    loading,
    loadError,
    reloadItems,
    profile,
    profileLoaded,
    addItem,
    updateItem,
    deleteItem,
  };
}
