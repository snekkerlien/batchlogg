import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getMaxVessels } from "@/lib/vessels/limits";
import { isActiveSubscriptionStatus, planForPriceIds } from "@/lib/billing/plans";

export async function syncSubscription(
  serviceRole: SupabaseClient,
  subscription: Stripe.Subscription
) {
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;
  const userId = subscription.metadata.user_id;

  let query = serviceRole
    .from("profiles")
    .select("id, account_tier, premium_grant_source, membership_status")
    .limit(1);
  query = userId
    ? query.eq("id", userId)
    : query.eq("stripe_customer_id", customerId);
  const { data: profiles, error: profileError } = await query;
  if (profileError) throw new Error(`Could not find subscription owner: ${profileError.message}`);
  const profile = profiles?.[0];
  if (!profile) {
    // Deleting an account ends its subscription, so the account can be gone by now.
    if (subscription.status === "canceled") return;
    throw new Error(`No Batchlogg profile is linked to Stripe customer ${customerId}`);
  }

  const active = isActiveSubscriptionStatus(subscription.status);
  const currentPeriodEnds = subscription.items.data
    .map((item) => item.current_period_end)
    .filter((value): value is number => typeof value === "number");
  let accountTier = profile.account_tier;
  const update: Record<string, string | number | null> = {
    stripe_customer_id: customerId,
    stripe_subscription_id: subscription.id,
    stripe_subscription_status: subscription.status,
    stripe_current_period_end: currentPeriodEnds.length
      ? new Date(Math.max(...currentPeriodEnds) * 1000).toISOString()
      : null,
  };

  if (profile.premium_grant_source === "stripe" || !profile.premium_grant_source) {
    accountTier = active
      ? planForPriceIds(subscription.items.data.map((item) => item.price.id))
      : "free";
    update.account_tier = accountTier;
    update.premium_grant_source = active ? "stripe" : null;
  }
  update.max_vessels = await getMaxVessels(serviceRole, accountTier, profile.membership_status);

  const { error: updateError } = await serviceRole
    .from("profiles")
    .update(update)
    .eq("id", profile.id);
  if (updateError) {
    throw new Error(`Could not sync Stripe subscription: ${updateError.message}`);
  }
}
