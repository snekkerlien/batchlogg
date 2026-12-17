export type PaidPlan = "premium" | "pro";

export const ACTIVE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"];

export function isPaidPlan(value: unknown): value is PaidPlan {
  return value === "premium" || value === "pro";
}

export function isActiveSubscriptionStatus(status: string | null | undefined) {
  return ACTIVE_SUBSCRIPTION_STATUSES.includes(status ?? "");
}

export function getPlanPriceId(plan: PaidPlan) {
  return plan === "pro" ? process.env.STRIPE_PRO_PRICE_ID : process.env.STRIPE_PREMIUM_PRICE_ID;
}

// The price on the subscription decides the tier, so upgrades made in Stripe stay in sync.
export function planForPriceIds(
  priceIds: readonly string[],
  proPriceId: string | undefined = process.env.STRIPE_PRO_PRICE_ID
): PaidPlan {
  return proPriceId && priceIds.includes(proPriceId) ? "pro" : "premium";
}
