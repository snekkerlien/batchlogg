import { NextResponse } from "next/server";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { sendPendingRefundStatusEmails } from "@/lib/billing/refundStatusEmail";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export async function POST(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  const role = authError ? "member" : await getMembershipRole(supabase, user);
  if (!user || !hasPermission(role, "manage_users")) {
    return NextResponse.redirect(new URL("/admin/feedback?error=forbidden", request.url), 303);
  }
  const form = await request.formData();
  const id = form.get("id")?.toString() ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.redirect(new URL("/admin/feedback?error=invalid", request.url), 303);
  }
  const { data: feedback, error } = await serviceRole
    .from("feedback")
    .select("id")
    .eq("id", id)
    .eq("category", "refund_request")
    .maybeSingle();
  if (error || !feedback) {
    if (error) console.error("Could not verify refund request", error);
    return NextResponse.redirect(new URL("/admin/feedback?error=notfound", request.url), 303);
  }
  try {
    const sent = await sendPendingRefundStatusEmails(serviceRole, id);
    return NextResponse.redirect(new URL(
      sent ? "/admin/feedback" : "/admin/feedback?error=refund-email",
      request.url
    ), 303);
  } catch (sendError) {
    console.error("Could not retry refund status emails", sendError);
    return NextResponse.redirect(new URL("/admin/feedback?error=refund-email", request.url), 303);
  }
}
