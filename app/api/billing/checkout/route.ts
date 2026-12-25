import type Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { CHECKOUT_READY } from "@/lib/billing/purchases";
import { getBillingBaseUrl, getStripeClient } from "@/lib/billing/stripe";
import {
  getPlanPriceId,
  isActiveSubscriptionStatus,
  isPaidPlan,
  type PaidPlan,
} from "@/lib/billing/plans";
import { isFeatureEnabled } from "@/lib/features/toggles";
import { syncSubscription } from "@/lib/billing/subscriptionSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readPlan(request: NextRequest): Promise<PaidPlan | null> {
  const text = await request.text();
  if (!text) return "premium";
  if (text.length > 1_000) return null;
  try {
    const plan = (JSON.parse(text) as { plan?: unknown })?.plan ?? "premium";
    return isPaidPlan(plan) ? plan : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!CHECKOUT_READY || !(await isFeatureEnabled(serviceRole, "payments"))) {
    return NextResponse.json({ error: "Paid plans are not open for purchase yet." }, { status: 503 });
  }

  const plan = await readPlan(request);
  if (!plan) {
    return NextResponse.json({ error: "Choose a valid plan" }, { status: 400 });
  }

  const isPro = plan === "pro";
  const priceId = getPlanPriceId(plan);
  if (!priceId) {
    return NextResponse.json(
      { error: isPro ? "Pro checkout is not configured yet" : "Premium checkout is not configured yet" },
      { status: 503 }
    );
  }

  try {
    const { data: profile, error: profileError } = await serviceRole
      .from("profiles")
      .select(
        "account_tier, premium_grant_source, stripe_customer_id, stripe_subscription_id, stripe_subscription_status"
      )
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw new Error(`Could not load billing profile: ${profileError.message}`);
    if (!profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }
    if (profile.account_tier === "pro") {
      return NextResponse.json(
        { error: isPro ? "Pro is already active" : "Pro already includes Premium" },
        { status: 409 }
      );
    }

    const hasStripePremium =
      profile.account_tier === "premium" &&
      profile.premium_grant_source === "stripe" &&
      isActiveSubscriptionStatus(profile.stripe_subscription_status);
    if (plan === "premium" && profile.account_tier === "premium" && isActiveSubscriptionStatus(profile.stripe_subscription_status)) {
      return NextResponse.json({ error: "Premium is already active" }, { status: 409 });
    }
    if (plan === "pro" && profile.account_tier === "premium" && !hasStripePremium) {
      return NextResponse.json(
        { error: "Your Premium access was granted by Batchlogg. Contact us through Settings to upgrade to Pro." },
        { status: 409 }
      );
    }

    const stripe = getStripeClient();

    if (hasStripePremium && profile.stripe_subscription_id) {
      const subscription = await stripe.subscriptions.retrieve(profile.stripe_subscription_id);
      const subscriptionCustomerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;
      const item = subscription.items.data[0];
      if (
        subscriptionCustomerId !== profile.stripe_customer_id ||
        subscription.items.data.length !== 1 ||
        !item
      ) {
        return NextResponse.json(
          { error: "Could not verify the subscription for this account" },
          { status: 409 }
        );
      }

      // Charge the prorated difference now. The price only changes once that payment succeeds.
      const updated = await stripe.subscriptions.update(subscription.id, {
        items: [{ id: item.id, price: priceId }],
        proration_behavior: "always_invoice",
        payment_behavior: "pending_if_incomplete",
        metadata: { ...subscription.metadata, user_id: user.id },
        expand: ["latest_invoice"],
      });

      if (updated.pending_update) {
        const invoice = updated.latest_invoice as Stripe.Invoice | null;
        if (invoice?.hosted_invoice_url) {
          return NextResponse.json({ url: invoice.hosted_invoice_url });
        }
        return NextResponse.json(
          { error: "The upgrade payment could not be completed. Check your payment method in Manage subscription." },
          { status: 402 }
        );
      }

      await syncSubscription(serviceRole, updated);
      return NextResponse.json({ upgraded: true });
    }

    const baseUrl = getBillingBaseUrl();
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      client_reference_id: user.id,
      customer_email: user.email ?? undefined,
      metadata: { user_id: user.id, plan },
      subscription_data: { metadata: { user_id: user.id } },
      success_url: `${baseUrl}/premium?checkout=success`,
      cancel_url: `${baseUrl}/premium?checkout=cancelled`,
    });

    if (!session.url) {
      throw new Error("Stripe did not return a checkout URL");
    }
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Could not create Stripe checkout session", error);
    return NextResponse.json(
      { error: isPro ? "Could not start Pro checkout" : "Could not start Premium checkout" },
      { status: 500 }
    );
  }
}
