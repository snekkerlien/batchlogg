import { NextResponse } from "next/server";
import { listRefundPayments } from "@/lib/billing/refundPayments";
import { getStripeClient } from "@/lib/billing/stripe";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data: profile, error } = await serviceRole
    .from("profiles")
    .select("stripe_customer_id, stripe_subscription_id")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !profile) {
    console.error("Could not load billing profile for refund payments", error);
    return NextResponse.json({ error: "Could not load refund payments" }, { status: 500 });
  }

  try {
    const payments = await listRefundPayments(getStripeClient(), user.id, profile);
    const requestedIds = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data: requests, error: requestsError } = await serviceRole
        .from("refund_request_payments")
        .select("stripe_invoice_payment_id")
        .eq("user_id", user.id)
        .range(from, from + 999);
      if (requestsError) throw new Error(`Could not check existing refund requests: ${requestsError.message}`);
      for (const request of requests ?? []) requestedIds.add(request.stripe_invoice_payment_id);
      if (!requests || requests.length < 1000) break;
    }
    return NextResponse.json({
      payments: payments.map((payment) => ({
        ...payment,
        existingRequest: requestedIds.has(payment.id),
      })),
    });
  } catch (error) {
    console.error("Could not load refund payments from Stripe", error);
    return NextResponse.json({ error: "Could not load refund payments" }, { status: 500 });
  }
}
