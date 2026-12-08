import { NextResponse } from "next/server";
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

  const { data: requests, error } = await serviceRole
    .from("feedback")
    .select("id, status, created_at")
    .eq("user_id", user.id)
    .eq("category", "refund_request")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("Could not load refund requests", error);
    return NextResponse.json({ error: "Could not load refund requests" }, { status: 500 });
  }

  if (!requests?.length) return NextResponse.json({ requests: [] });
  const { data: payments, error: paymentError } = await serviceRole
    .from("refund_request_payments")
    .select("feedback_id, amount_paid, currency, paid_at, stripe_refunded_amount")
    .in("feedback_id", requests.map((request) => request.id));
  if (paymentError) {
    console.error("Could not load refund request payment details", paymentError);
    return NextResponse.json({ error: "Could not load refund requests" }, { status: 500 });
  }
  const paymentsByRequest = new Map((payments ?? []).map((payment) => [
    payment.feedback_id,
    { amount: payment.amount_paid, currency: payment.currency, paid_at: payment.paid_at, refunded_amount: payment.stripe_refunded_amount },
  ]));
  return NextResponse.json({
    requests: requests.map((request) => ({
      ...request,
      payment: paymentsByRequest.get(request.id) ?? null,
    })),
  });
}
