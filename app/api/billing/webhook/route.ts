import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { getStripeClient } from "@/lib/billing/stripe";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { syncSubscription } from "@/lib/billing/subscriptionSync";
import { syncRefundEvent } from "@/lib/billing/refundSync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function syncBrewerySubscription(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  subscription: Stripe.Subscription
) {
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;
  const breweryId = subscription.metadata.brewery_id;
  if (!breweryId) throw new Error("Brewery subscription is missing its brewery ID");

  const periodEnds = subscription.items.data
    .map((item) => item.current_period_end)
    .filter((value): value is number => typeof value === "number");
  const { error } = await serviceRole
    .from("brewery_accounts")
    .update({
      stripe_customer_id: customerId,
      stripe_subscription_id: subscription.id,
      stripe_subscription_status: subscription.status,
      stripe_current_period_end: periodEnds.length
        ? new Date(Math.max(...periodEnds) * 1000).toISOString()
        : null,
    })
    .eq("id", breweryId);
  if (error) throw new Error(`Could not sync brewery subscription: ${error.message}`);
}

export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !webhookSecret) {
    return NextResponse.json({ error: "Stripe webhook is not configured" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = getStripeClient().webhooks.constructEvent(
      await request.text(),
      signature,
      webhookSecret
    );
  } catch (error) {
    console.error("Stripe webhook signature verification failed", error);
    return NextResponse.json({ error: "Invalid Stripe signature" }, { status: 400 });
  }

  const { serviceRole } = supabaseServer();
  const { data: processedEvent, error: lookupError } = await serviceRole
    .from("stripe_webhook_events")
    .select("event_id")
    .eq("event_id", event.id)
    .maybeSingle();
  if (lookupError) {
    console.error("Could not check Stripe webhook idempotency", lookupError);
    return NextResponse.json({ error: "Could not process Stripe event" }, { status: 500 });
  }
  if (processedEvent) return NextResponse.json({ received: true });

  try {
    if (
      event.type === "refund.created" ||
      event.type === "refund.updated" ||
      event.type === "refund.failed" ||
      event.type === "charge.refund.updated" ||
      event.type === "charge.refunded"
    ) {
      await syncRefundEvent(getStripeClient(), serviceRole, event);
    } else if (event.type.startsWith("customer.subscription.")) {
      const subscription = event.data.object as Stripe.Subscription;
      if (subscription.metadata.brewery_id) {
        await syncBrewerySubscription(serviceRole, subscription);
      } else {
        await syncSubscription(serviceRole, subscription);
      }
    } else if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "subscription" && session.subscription) {
        const subscriptionId =
          typeof session.subscription === "string"
            ? session.subscription
            : session.subscription.id;
        const subscription = await getStripeClient().subscriptions.retrieve(subscriptionId);
        if (subscription.metadata.brewery_id) {
          await syncBrewerySubscription(serviceRole, subscription);
        } else {
          await syncSubscription(serviceRole, subscription);
        }
      }
    }

    const { error: insertError } = await serviceRole
      .from("stripe_webhook_events")
      .insert({ event_id: event.id });
    if (insertError && insertError.code !== "23505") {
      throw new Error(`Could not mark Stripe event processed: ${insertError.message}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error(`Could not process Stripe event ${event.id}`, error);
    return NextResponse.json({ error: "Could not process Stripe event" }, { status: 500 });
  }
}
