"use client";

import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { forgetSharedRequests, shareRequest } from "@/lib/sharedRequests";

// Added when this file is loaded, so it runs before the parts of the page that load again.
if (typeof window !== "undefined") {
  for (const event of [
    "batchlogg-preferences-saved",
    "batchlogg-profile-restored",
    "batchlogg-profile-created",
    "batchlogg-guides-enabled-changed",
  ]) {
    window.addEventListener(event, forgetSharedRequests);
  }
}

/** The answer of /api/profile, or null for an account without a profile. Shared by the whole page. */
export function loadProfile(session: { access_token: string; user: { id: string } }): Promise<any | null> {
  return shareRequest(`profile:${session.user.id}`, async () => {
    const response = await fetch("/api/profile", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Could not load the profile (${response.status})`);
    return response.json();
  });
}

/** Like loadProfile, for parts that know who is signed in but don't have the session. */
export async function loadProfileOf(userId: string): Promise<any | null> {
  const { data: { session }, error } = await supabaseBrowser.auth.getSession();
  if (error) throw error;
  if (session?.user.id !== userId) throw new Error("The signed-in account changed");
  return loadProfile(session);
}

export function loadRole(userId: string): Promise<{ role: string }> {
  return shareRequest(`role:${userId}`, async () => {
    const response = await fetch("/api/session", { cache: "no-store", credentials: "include" });
    if (!response.ok) throw new Error(`Could not load membership role (${response.status})`);
    return response.json();
  });
}

export function loadFeatures(): Promise<Record<string, boolean>> {
  return shareRequest("features", async () => {
    const response = await fetch("/api/features", { cache: "no-store" });
    if (!response.ok) throw new Error(`Could not load feature settings (${response.status})`);
    return response.json();
  });
}
