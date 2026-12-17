import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { hasPremiumEntitlement, hasProEntitlement } from "@/lib/auth/permissions";

export { hasPremiumEntitlement, hasProEntitlement } from "@/lib/auth/permissions";

export const PLAN_TIERS = ["free", "premium", "pro"] as const;

export type PlanTier = (typeof PLAN_TIERS)[number];

export function isPlanTier(value: unknown): value is PlanTier {
  return typeof value === "string" && (PLAN_TIERS as readonly string[]).includes(value);
}

export function normalizePlanTier(value: unknown): PlanTier {
  return value === "premium" || value === "pro" ? value : "free";
}

export function planTierLabel(value: unknown) {
  const tier = normalizePlanTier(value);
  return tier === "pro" ? "Pro" : tier === "premium" ? "Premium" : "Free";
}

export async function hasProAccess(
  serviceRole: SupabaseClient,
  userId: string
): Promise<boolean> {
  const { data, error } = await serviceRole
    .from("profiles")
    .select("account_tier, membership_status")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("Could not verify Pro access", error);
    throw new Error("Could not verify Pro access");
  }
  if (!data) {
    throw new Error("Could not verify Pro access: profile not found");
  }

  return hasProEntitlement(data.account_tier, data.membership_status);
}

export async function hasPremiumAccess(
  serviceRole: SupabaseClient,
  userId: string
): Promise<boolean> {
  const { data, error } = await serviceRole
    .from("profiles")
    .select("account_tier, membership_status")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    console.error("Could not verify Premium access", error);
    throw new Error("Could not verify Premium access");
  }

  if (!data) {
    throw new Error("Could not verify Premium access: profile not found");
  }

  return hasPremiumEntitlement(data.account_tier, data.membership_status);
}

export async function premiumGateResponse(
  serviceRole: SupabaseClient,
  userId: string
): Promise<NextResponse | null> {
  try {
    if (await hasPremiumAccess(serviceRole, userId)) return null;
    return NextResponse.json(
      { error: "This feature requires Premium.", upgradeUrl: "/premium" },
      { status: 403 }
    );
  } catch (error) {
    console.error("Could not verify Premium feature access", error);
    return NextResponse.json(
      { error: "Could not verify Premium access" },
      { status: 500 }
    );
  }
}
