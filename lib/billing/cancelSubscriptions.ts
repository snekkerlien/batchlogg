import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

const ENDED = ["canceled", "incomplete_expired"];

/**
 * Ends the user's own subscription and those of their businesses, so nobody is charged for a
 * deleted account. Throws if that isn't certain; the account must then not be deleted.
 */
export async function cancelUserSubscriptions(
  serviceRole: SupabaseClient,
  userId: string,
  getStripe: () => Pick<Stripe, "subscriptions">,
) {
  const [profile, businesses] = await Promise.all([
    serviceRole.from("profiles").select("stripe_subscription_id").eq("id", userId).maybeSingle(),
    serviceRole.from("brewery_accounts").select("stripe_subscription_id").eq("owner_id", userId),
  ]);
  if (profile.error) throw new Error(`Could not load the subscription: ${profile.error.message}`);
  if (businesses.error) throw new Error(`Could not load business subscriptions: ${businesses.error.message}`);

  const ids = new Set(
    [profile.data, ...(businesses.data ?? [])].flatMap((row) => row?.stripe_subscription_id ?? []),
  );
  for (const id of ids) {
    const { subscriptions } = getStripe();
    try {
      const subscription = await subscriptions.retrieve(id);
      if (!ENDED.includes(subscription.status)) await subscriptions.cancel(id);
    } catch (error) {
      // Stripe no longer has it, so there is nothing to charge.
      if ((error as { code?: string }).code !== "resource_missing") throw error;
    }
  }
}
