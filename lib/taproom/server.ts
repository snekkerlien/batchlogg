import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getMembershipRole } from "@/lib/auth/permissions";
import { checkConnectAccess } from "@/lib/connect/auth";
import { isUuid } from "@/lib/connect/readings";
import { isFeatureEnabled } from "@/lib/features/toggles";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { DEFAULT_GLASS_SIZE_L } from "@/lib/taproom/pours";

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

export const CONTAINER_COLUMNS =
  "id, kind, name, status, capacity, remaining, tare_weight_kg, gas_type, batch_id, beer_name, abv, tap_number, filled_at, tapped_at, level_source, level_updated_at, created_at, updated_at";

export const SETTINGS_COLUMNS =
  "glass_size_l, tap_list_name, tap_list_enabled, tap_list_token, guests_can_pour";

export type TaproomSettings = {
  glassSize: number;
  tapListName: string;
  tapListEnabled: boolean;
  tapListToken: string | null;
  guestsCanPour: boolean;
};

export function toTaproomSettings(row: Record<string, unknown> | null): TaproomSettings {
  return {
    glassSize: Number(row?.glass_size_l ?? DEFAULT_GLASS_SIZE_L),
    tapListName: typeof row?.tap_list_name === "string" ? row.tap_list_name : "",
    tapListEnabled: row?.tap_list_enabled === true,
    tapListToken: typeof row?.tap_list_token === "string" ? row.tap_list_token : null,
    guestsCanPour: row?.guests_can_pour === true,
  };
}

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

/**
 * Checks the scale chosen for a container before anything is saved. Undefined leaves the scale as it is
 * and null takes the container off its scale. Returns the response to send when the choice is not allowed.
 */
export async function checkScaleChoice(serviceRole: ServiceRole, userId: string, scaleId: unknown) {
  if (scaleId === undefined || scaleId === null) return null;
  if (!isUuid(scaleId)) return NextResponse.json({ error: "Choose a valid scale" }, { status: 400 });
  const denied = await checkConnectAccess(serviceRole, userId);
  if (denied) return denied;
  const { data, error } = await serviceRole
    .from("taproom_scales")
    .select("id")
    .eq("id", scaleId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("Could not verify the keg scale", error);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 503 });
  }
  return data ? null : NextResponse.json({ error: "Choose a valid scale" }, { status: 400 });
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
