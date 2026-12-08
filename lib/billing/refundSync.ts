import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getChargeRefundSummary } from "./refundPayments";
import { sendPendingRefundStatusEmails } from "./refundStatusEmail";

type RefundEvent =
  | Stripe.ChargeRefundedEvent
  | Stripe.ChargeRefundUpdatedEvent
  | Stripe.RefundCreatedEvent
  | Stripe.RefundUpdatedEvent
  | Stripe.RefundFailedEvent;

function objectId(value: string | { id: string } | null) {
  return typeof value === "string" ? value : value?.id ?? null;
}

export async function syncRefundEvent(
  stripe: Stripe,
  serviceRole: SupabaseClient,
  event: RefundEvent
) {
  let chargeId: string | null;
  if (event.type === "charge.refunded") {
    chargeId = event.data.object.id;
  } else {
    const refund = event.data.object;
    chargeId = objectId(refund.charge);
    if (!chargeId) {
      const currentRefund = await stripe.refunds.retrieve(refund.id);
      chargeId = objectId(currentRefund.charge);
    }
  }
  if (!chargeId) throw new Error("Refund event has no charge to synchronize");
  await syncRefundCharge(stripe, serviceRole, chargeId, event.livemode, event.created);
}

export async function syncRefundCharge(
  stripe: Stripe,
  serviceRole: SupabaseClient,
  chargeId: string,
  livemode: boolean,
  eventCreated: number
) {
  const snapshotStartedAt = new Date().toISOString();
  const { charge, refundedAmount, pendingAmount, latestStatus, latestRefundId } =
    await getChargeRefundSummary(stripe, chargeId);
  if (charge.livemode !== livemode) throw new Error("Refund event mode does not match charge");
  const { data, error } = await serviceRole.rpc("sync_refund_payment", {
    p_charge_id: charge.id,
    p_payment_intent_id: objectId(charge.payment_intent),
    p_livemode: charge.livemode,
    p_captured_amount: charge.amount_captured,
    p_refunded_amount: refundedAmount,
    p_pending_amount: pendingAmount,
    p_latest_status: latestStatus,
    p_latest_refund_id: latestRefundId,
    p_event_created: eventCreated,
    p_snapshot_started_at: snapshotStartedAt,
  });
  if (error) throw new Error(`Could not synchronize refund payment: ${error.message}`);
  if (!Array.isArray(data)) throw new Error("Refund synchronization returned an invalid result");

  for (const row of data) {
    if (typeof row?.feedback_id !== "string") throw new Error("Refund synchronization returned an invalid request ID");
    const sent = await sendPendingRefundStatusEmails(serviceRole, row.feedback_id);
    if (!sent && process.env.EMAIL_NOTIFICATIONS_ENABLED === "true") {
      throw new Error("Refund status email delivery failed; retrying webhook");
    }
  }
}
