import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getMembershipRole } from "@/lib/auth/permissions";
import { isFeatureEnabled } from "@/lib/features/toggles";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

export const CONTAINER_COLUMNS =
  "id, kind, name, status, capacity, remaining, tare_weight_kg, gas_type, batch_id, beer_name, abv, tap_number, filled_at, tapped_at, level_source, level_updated_at, created_at, updated_at";

/** Signs in the request and hides the Taproom API until the feature is rolled out. */
export async function authorizeTaproomRequest() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }
  const role = await getMembershipRole(supabase, user);
  if (role !== "developer" && !(await isFeatureEnabled(supabase, "taproom"))) {
    return { response: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  }
  return { user, serviceRole };
}

/** The Taproom rollout check for Connect requests, which carry a Connect token instead of cookies. */
export async function isTaproomAvailableTo(serviceRole: ServiceRole, userId: string) {
  const role = await getMembershipRole(serviceRole, { id: userId } as User);
  return role === "developer" || (await isFeatureEnabled(serviceRole, "taproom"));
}

/** Kegs may only show beer from the user's own batches. */
export async function ownsBatch(serviceRole: ServiceRole, userId: string, batchId: string) {
  const { data, error } = await serviceRole
    .from("batches")
    .select("id")
    .eq("id", batchId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}
