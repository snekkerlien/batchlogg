import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { writeAdminAuditEvent } from "@/lib/admin/auditLog";
import { sendPendingRefundStatusEmails } from "@/lib/billing/refundStatusEmail";

const ADMIN_REFUND_STATUSES = ["pending", "approved", "denied"];

export async function POST(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  const role = authError ? "member" : await getMembershipRole(supabase, user);
  if (!user || !hasPermission(role, "manage_users")) {
    return NextResponse.redirect(new URL("/admin/feedback?error=forbidden", request.url));
  }

  const form = await request.formData();
  const id = form.get("id")?.toString();
  const status = form.get("status")?.toString();

  if (!id || !status) {
    return NextResponse.json({ error: "Missing id or status" }, { status: 400 });
  }

  const { data: feedback, error: feedbackError } = await serviceRole
    .from("feedback")
    .select("id, category, status")
    .eq("id", id)
    .maybeSingle();
  if (feedbackError) {
    console.error("Could not load feedback before updating its status", feedbackError);
    return NextResponse.json({ error: "Could not load feedback" }, { status: 500 });
  }
  if (!feedback) {
    return NextResponse.redirect(new URL("/admin/feedback?error=notfound", request.url));
  }
  if (
    feedback.category === "refund_request" &&
    !ADMIN_REFUND_STATUSES.includes(status)
  ) {
    return NextResponse.json({ error: "Invalid refund request status" }, { status: 400 });
  }
  if (
    feedback.category === "refund_request" &&
    ["processing", "partially_refunded", "refunded"].includes(feedback.status)
  ) {
    return NextResponse.redirect(new URL("/admin/feedback?error=stripe-status", request.url), 303);
  }

  let update = serviceRole
    .from("feedback")
    .update({ status })
    .eq("id", id);
  if (feedback.category === "refund_request") update = update.eq("status", feedback.status);
  const { data, error } = await update
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Could not update feedback status", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.redirect(new URL("/admin/feedback?error=conflict", request.url), 303);
  }
  const audited = await writeAdminAuditEvent(serviceRole, {
    actorId: user.id,
    action: "feedback.status_updated",
    targetType: "feedback",
    targetId: id,
    details: { status },
  });

  if (feedback.category === "refund_request") {
    try {
      if (!(await sendPendingRefundStatusEmails(serviceRole, id))) {
        return NextResponse.redirect(new URL("/admin/feedback?error=refund-email", request.url), 303);
      }
    } catch (notificationError) {
      console.error("Could not deliver refund status notification", notificationError);
      return NextResponse.redirect(new URL("/admin/feedback?error=refund-email", request.url), 303);
    }
  }
  if (!audited) return NextResponse.redirect(new URL("/admin/feedback?error=audit", request.url), 303);
  return NextResponse.redirect(new URL("/admin/feedback", request.url), 303);
}
