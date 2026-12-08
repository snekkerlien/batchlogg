import Stripe from "stripe";

type BillingProfile = {
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
};

export type RefundPayment = {
  id: string;
  amount: number;
  currency: string;
  paidAt: number;
  refundedAmount: number;
  pendingAmount: number;
  selectable: boolean;
  existingRequest?: boolean;
};

export class RefundPaymentUnavailableError extends Error {}

function objectId(value: string | { id?: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id ?? null;
}

function subscriptionBelongsToUser(
  subscription: Stripe.Subscription,
  userId: string,
  profile: BillingProfile
) {
  return subscription.metadata.user_id === userId || (
    subscription.id === profile.stripe_subscription_id &&
    objectId(subscription.customer) === profile.stripe_customer_id
  );
}

function paidPayment(
  payment: Stripe.InvoicePayment
): payment is Stripe.InvoicePayment & {
  amount_paid: number;
  status_transitions: Stripe.InvoicePayment.StatusTransitions & { paid_at: number };
} {
  return payment.status === "paid" &&
    typeof payment.amount_paid === "number" &&
    payment.amount_paid > 0 &&
    payment.status_transitions.paid_at !== null;
}

export async function getChargeRefundSummary(stripe: Stripe, chargeId: string) {
  const charge = await stripe.charges.retrieve(chargeId);
  let refundedAmount = 0;
  let pendingAmount = 0;
  let latestStatus: string | null = null;
  let latestRefundId: string | null = null;
  let latestCreated = -1;
  for await (const refund of stripe.refunds.list({ charge: chargeId, limit: 100 })) {
    if (refund.status === "succeeded") refundedAmount += refund.amount;
    if (refund.status === "pending" || refund.status === "requires_action") {
      pendingAmount += refund.amount;
    }
    if (refund.created > latestCreated) {
      latestCreated = refund.created;
      latestStatus = refund.status;
      latestRefundId = refund.id;
    }
  }
  return { charge, refundedAmount, pendingAmount, latestStatus, latestRefundId };
}

async function paymentChargeId(stripe: Stripe, payment: Stripe.InvoicePayment) {
  if (payment.payment.type === "charge") return objectId(payment.payment.charge);
  const paymentIntentId = objectId(payment.payment.payment_intent);
  if (!paymentIntentId) throw new Error("The selected payment is missing its payment intent");
  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
  return objectId(paymentIntent.latest_charge);
}

export async function listRefundPayments(
  stripe: Stripe,
  userId: string,
  profile: BillingProfile
): Promise<RefundPayment[]> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Invalid user ID");

  const subscriptions = new Map<string, Stripe.Subscription>();
  for await (const subscription of stripe.subscriptions.search({
    query: `metadata['user_id']:'${userId}'`,
    limit: 100,
  })) {
    if (subscriptionBelongsToUser(subscription, userId, profile)) {
      subscriptions.set(subscription.id, subscription);
    }
  }
  if (profile.stripe_subscription_id && !subscriptions.has(profile.stripe_subscription_id)) {
    const subscription = await stripe.subscriptions.retrieve(profile.stripe_subscription_id);
    if (!subscriptionBelongsToUser(subscription, userId, profile)) {
      throw new Error("Stripe subscription does not match the billing profile");
    }
    subscriptions.set(subscription.id, subscription);
  }

  const payments: RefundPayment[] = [];
  for (const subscription of subscriptions.values()) {
    const customer = objectId(subscription.customer);
    if (!customer) throw new Error("Stripe subscription is missing its customer");
    for await (const invoice of stripe.invoices.list({
      customer,
      subscription: subscription.id,
      limit: 100,
    })) {
      if (!invoice.id) throw new Error("Stripe invoice is missing its ID");
      for await (const payment of stripe.invoicePayments.list({
        invoice: invoice.id,
        status: "paid",
        limit: 100,
      })) {
        if (paidPayment(payment)) {
          const chargeId = await paymentChargeId(stripe, payment);
          if (!chargeId) continue;
          const summary = await getChargeRefundSummary(stripe, chargeId);
          payments.push({
            id: payment.id,
            amount: payment.amount_paid,
            currency: payment.currency,
            paidAt: payment.status_transitions.paid_at,
            refundedAmount: summary.refundedAmount,
            pendingAmount: summary.pendingAmount,
            selectable: summary.charge.amount_captured === payment.amount_paid &&
              summary.pendingAmount === 0 &&
              summary.refundedAmount < summary.charge.amount_captured,
          });
        }
      }
    }
  }
  return payments.sort((a, b) => b.paidAt - a.paidAt);
}

export async function getRefundPaymentDetails(
  stripe: Stripe,
  userId: string,
  profile: BillingProfile,
  paymentId: string
) {
  const payment = await stripe.invoicePayments.retrieve(paymentId);
  if (!paidPayment(payment)) throw new Error("The selected payment is not a paid invoice payment");
  const invoiceId = objectId(payment.invoice);
  if (!invoiceId) throw new Error("The selected payment is missing its invoice");
  const invoice = await stripe.invoices.retrieve(invoiceId);
  const subscriptionId = objectId(invoice.parent?.subscription_details?.subscription);
  const customerId = objectId(invoice.customer);
  if (!subscriptionId || !customerId) throw new Error("The selected payment is not a subscription payment");

  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (
    !subscriptionBelongsToUser(subscription, userId, profile) ||
    objectId(subscription.customer) !== customerId
  ) {
    throw new Error("The selected payment does not belong to this account");
  }

  let paymentIntentId: string | null = null;
  let chargeId: string | null = null;
  if (payment.payment.type === "payment_intent") {
    paymentIntentId = objectId(payment.payment.payment_intent);
    if (!paymentIntentId) throw new Error("The selected payment is missing its payment intent");
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    chargeId = objectId(paymentIntent.latest_charge);
  } else {
    chargeId = objectId(payment.payment.charge);
    if (!chargeId) throw new Error("The selected payment is missing its charge");
  }
  if (!chargeId) throw new RefundPaymentUnavailableError("The selected payment has no charge to refund");
  const summary = await getChargeRefundSummary(stripe, chargeId);
  if (summary.charge.amount_captured !== payment.amount_paid) {
    throw new RefundPaymentUnavailableError("This payment requires manual verification");
  }
  if (summary.pendingAmount > 0) throw new RefundPaymentUnavailableError("A refund is already processing for this payment");
  if (summary.refundedAmount >= summary.charge.amount_captured) {
    throw new RefundPaymentUnavailableError("This payment has already been fully refunded");
  }

  return {
    customerId,
    subscriptionId,
    invoiceId,
    invoicePaymentId: payment.id,
    paymentIntentId,
    chargeId,
    amount: payment.amount_paid,
    currency: payment.currency,
    paidAt: payment.status_transitions.paid_at,
    livemode: payment.livemode,
    refundedAmount: summary.refundedAmount,
    latestRefundId: summary.latestRefundId,
    latestStatus: summary.latestStatus,
  };
}
