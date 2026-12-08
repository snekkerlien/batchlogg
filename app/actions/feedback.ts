"use server";

import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { sendStaffNotification } from "@/lib/notifications/email";
import { getStripeClient } from "@/lib/billing/stripe";
import { getRefundPaymentDetails, RefundPaymentUnavailableError } from "@/lib/billing/refundPayments";
import { syncRefundCharge } from "@/lib/billing/refundSync";

const FEEDBACK_CATEGORIES = ["feedback", "suggestion", "bug"] as const;

export async function submitFeedback(formData: FormData) {
  const { supabase, serviceRole } = supabaseServer();

  // Get user
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");

  // Extract fields
  const category = formData.get("category")?.toString() ?? "";
  const message = formData.get("message")?.toString().trim() ?? "";

  // Validate
  if (!FEEDBACK_CATEGORIES.some((value) => value === category)) {
    throw new Error("Choose a valid category");
  }
  if (message.length < 3 || message.length > 3000) {
    throw new Error("Write between 3 and 3000 characters");
  }

  // Fetch username
  const { data: profile } = await supabase
    .from("profiles")
    .select("username")
    .eq("id", user.id)
    .maybeSingle();

  // Insert feedback
  const { error } = await serviceRole
    .from("feedback")
    .insert({
      user_id: user.id,
      username: profile?.username ?? null,
      email: user.email ?? null,
      category,
      message,
    });

  if (error) throw new Error(`Could not send feedback: ${error.message}`);

  let notificationSent = true;
  try {
    await sendStaffNotification(serviceRole, {
      subject: `New ${category} submission`,
      text: `From: ${profile?.username ?? user.email ?? "A member"}\nEmail: ${user.email ?? "Not provided"}\n\n${message}`,
      path: "/admin/feedback",
    });
  } catch (notificationError) {
    notificationSent = false;
    console.error("Feedback was saved but its email notification failed", notificationError);
  }

  return { notificationSent };
}

export async function submitRefundRequest(formData: FormData) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");

  const message = formData.get("message")?.toString().trim() ?? "";
  if (message.length < 3 || message.length > 2000) {
    throw new Error("Write between 3 and 2000 characters");
  }
  const paymentId = formData.get("payment_id")?.toString() ?? "";
  if (!/^inpay_[A-Za-z0-9]+$/.test(paymentId)) {
    throw new Error("Choose a valid payment");
  }

  const { data: profile, error: profileError } = await serviceRole
    .from("profiles")
    .select("username, stripe_customer_id, stripe_subscription_id")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw new Error(`Could not load billing profile: ${profileError.message}`);
  if (!profile) throw new Error("Billing profile not found");

  let payment;
  try {
    payment = await getRefundPaymentDetails(getStripeClient(), user.id, profile, paymentId);
  } catch (error) {
    if (error instanceof RefundPaymentUnavailableError) {
      return { error: "payment_unavailable" as const };
    }
    throw error;
  }
  const { data: request, error: insertError } = await serviceRole
    .rpc("create_refund_request", {
      p_user_id: user.id,
      p_username: profile.username,
      p_email: user.email ?? null,
      p_message: message,
      p_customer_id: payment.customerId,
      p_subscription_id: payment.subscriptionId,
      p_invoice_id: payment.invoiceId,
      p_invoice_payment_id: payment.invoicePaymentId,
      p_payment_intent_id: payment.paymentIntentId,
      p_charge_id: payment.chargeId,
      p_amount_paid: payment.amount,
      p_currency: payment.currency,
      p_paid_at: new Date(payment.paidAt * 1000).toISOString(),
      p_livemode: payment.livemode,
      p_refunded_amount: payment.refundedAmount,
      p_latest_refund_id: payment.latestRefundId,
      p_latest_status: payment.latestStatus,
    })
    .single();
  if (insertError?.code === "23505") return { error: "duplicate" as const };
  if (insertError) throw new Error(`Could not save refund request: ${insertError.message}`);
  const savedRequest: unknown = request;
  if (
    typeof savedRequest !== "object" || savedRequest === null ||
    !("id" in savedRequest) || typeof savedRequest.id !== "string" ||
    !("status" in savedRequest) || savedRequest.status !== "pending" ||
    !("created_at" in savedRequest) || typeof savedRequest.created_at !== "string"
  ) {
    throw new Error("Refund request was saved but the database returned an invalid result");
  }

  let syncFailed = false;
  try {
    await syncRefundCharge(
      getStripeClient(), serviceRole, payment.chargeId, payment.livemode,
      Math.floor(Date.now() / 1000)
    );
  } catch (syncError) {
    syncFailed = true;
    console.error("Refund request was saved but could not be reconciled with Stripe", syncError);
    const { error } = await serviceRole.from("refund_request_payments")
      .update({ stripe_sync_issue: "Automatic synchronization failed. Verify this payment in Stripe." })
      .eq("feedback_id", savedRequest.id);
    if (error) console.error("Could not record refund synchronization failure", error);
  }

  let notificationSent = true;
  try {
    await sendStaffNotification(serviceRole, {
      subject: "New Premium refund request",
      text: `From: ${profile.username ?? user.email ?? "A member"}\nEmail: ${user.email ?? "Not provided"}\n\n${message}${syncFailed ? "\n\nAutomatic synchronization failed; verify the payment in Stripe." : ""}`,
      path: "/admin/feedback",
    });
  } catch (notificationError) {
    notificationSent = false;
    console.error("Refund request was saved but its email notification failed", notificationError);
  }

  return {
    request: {
      id: savedRequest.id,
      status: "pending" as const,
      created_at: savedRequest.created_at,
      payment: {
        amount: payment.amount,
        currency: payment.currency,
        paid_at: new Date(payment.paidAt * 1000).toISOString(),
        refunded_amount: payment.refundedAmount,
      },
    },
    notificationSent,
    syncFailed,
  };
}
