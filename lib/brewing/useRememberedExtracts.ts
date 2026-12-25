"use client";

import { useEffect, useState } from "react";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { rememberExtracts, type RememberedExtracts } from "@/lib/brewing/rememberedExtract";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";

const NOTHING: RememberedExtracts = new Map();

/** The extracts from the brewer's own latest recipes and batches. */
export function useRememberedExtracts() {
  const { user } = useAuthContext();
  const userId = user?.id;
  const [remembered, setRemembered] = useState(NOTHING);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void Promise.all((["recipes", "batches"] as const).map(async (table) => {
      const { data, error } = await supabaseBrowser
        .from(table)
        .select("malts, created_at")
        .eq("user_id", userId)
        .eq("type", "Beer")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    })).then((tables) => {
      const rows = tables.flat().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      if (active) setRemembered(rememberExtracts(rows));
    }).catch((error) => console.error("Could not load the extracts from earlier recipes", error));
    return () => {
      active = false;
    };
  }, [userId]);

  return remembered;
}
