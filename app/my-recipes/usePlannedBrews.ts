"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { allocatePlans, type PlannedBrew, type StockItem } from "@/lib/brewing/plannedBrews";
import { loadPlannedBrews, withBatchReservations } from "@/lib/inventory/loadReservations";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { loadAllRows } from "@/lib/supabase/loadAllRows";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";

type Loaded = {
  plans: PlannedBrew[];
  /** The inventory with what batches have reserved, or null when the brewer doesn't use it for batches. */
  items: StockItem[] | null;
};

export function usePlannedBrews(userId: string | undefined) {
  const [loaded, setLoaded] = useState<Loaded | null>(() => recallPage<Loaded>(userId, "planned-brews") ?? null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      const [plans, { data: profile, error }, rows] = await Promise.all([
        loadPlannedBrews(supabaseBrowser, userId),
        supabaseBrowser.from("profiles").select("use_inventory_for_batches").eq("id", userId).maybeSingle(),
        loadAllRows((from, to) =>
          supabaseBrowser
            .from("inventory_items")
            .select("id, name, amount, unit, category, subcategory")
            .eq("user_id", userId)
            .order("id")
            .range(from, to)
        ),
      ]);
      if (error) throw error;
      const items = profile?.use_inventory_for_batches === true
        ? await withBatchReservations(supabaseBrowser, userId, rows as StockItem[])
        : null;
      const next = { plans, items };
      setLoaded(next);
      setFailed(false);
      rememberPage(userId, "planned-brews", next);
    } catch (error) {
      console.error("Could not load planned brews", error);
      setFailed(true);
    }
  }, [userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const plans = useMemo(() => loaded?.plans ?? [], [loaded]);
  const items = loaded?.items ?? null;
  const stock = useMemo(() => (items ? allocatePlans(plans, items).stock : null), [plans, items]);
  return { plans, items, stock, failed, reload };
}
