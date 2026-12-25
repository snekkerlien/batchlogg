"use client";

import { useEffect, useState } from "react";
import { useAuthContext } from "@/app/providers/AuthProvider";
import { loadProfile } from "@/lib/auth/ownProfile";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";

/**
 * Whether to show Batchlogg Connect features. False until Pro is confirmed, so they never flash up
 * for other users. This only hides them; the API routes check Pro themselves.
 */
export function useProAccess() {
  const { user } = useAuthContext();
  const userId = user?.id;
  const [hasProAccess, setHasProAccess] = useState(false);

  useEffect(() => {
    setHasProAccess(false);
    if (!userId) return;
    let active = true;
    async function load() {
      try {
        const { data: { session } } = await supabaseBrowser.auth.getSession();
        if (!session) return;
        const profile = await loadProfile(session);
        if (active) setHasProAccess(profile?.has_pro_access === true);
      } catch (error) {
        console.error("Could not verify Pro access", error);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId]);

  return hasProAccess;
}
