import type { SupabaseClient } from "@supabase/supabase-js";

export const GLASS_SIZES_L = [0.2, 0.25, 0.33, 0.4, 0.5, 0.57, 1] as const;
export const DEFAULT_GLASS_SIZE_L = 0.4;
export const TAP_LIST_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type PourResult =
  | { status: "ok"; pourId: string; remaining: number }
  | { status: "not_found" | "empty" | "limit" | "failed" };

export type UndoResult =
  | { status: "ok"; containerId: string; remaining: number }
  | { status: "not_found" | "failed" };

export function parseGlassSize(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const amount = Math.round(value * 100) / 100;
  return amount >= 0.05 && amount <= 2 ? amount : null;
}

/** The sizes a guest can choose from: the usual ones and the owner's own glass. */
export function guestGlassSizes(ownerSize: number) {
  return [...new Set<number>([...GLASS_SIZES_L, ownerSize])].sort((a, b) => a - b);
}

export async function pourFromKeg(
  serviceRole: SupabaseClient,
  userId: string,
  containerId: string,
  amount: number,
  guest: boolean
): Promise<PourResult> {
  const { data, error } = await serviceRole.rpc("pour_from_keg", {
    p_user_id: userId,
    p_container_id: containerId,
    p_amount: amount,
    p_guest: guest,
  });
  if (error || !data) {
    console.error("Could not save a pour", error);
    return { status: "failed" };
  }
  return data.status === "ok"
    ? { status: "ok", pourId: data.pour_id, remaining: Number(data.remaining) }
    : { status: data.status };
}

export async function undoPour(
  serviceRole: SupabaseClient,
  userId: string,
  pourId: string,
  guest: boolean
): Promise<UndoResult> {
  const { data, error } = await serviceRole.rpc("undo_keg_pour", {
    p_user_id: userId,
    p_pour_id: pourId,
    p_guest: guest,
  });
  if (error || !data) {
    console.error("Could not undo a pour", error);
    return { status: "failed" };
  }
  return data.status === "ok"
    ? { status: "ok", containerId: data.container_id, remaining: Number(data.remaining) }
    : { status: "not_found" };
}
