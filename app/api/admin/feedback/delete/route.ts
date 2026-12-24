import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { revalidatePath } from "next/cache";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { writeAdminAuditEvent } from "@/lib/admin/auditLog";
import { feedbackPath, parseFeedbackProduct, type FeedbackProduct } from "@/lib/admin/feedbackFilter";

// 303 makes the browser load the page normally instead of submitting the form to it again.
function redirectToFeedback(
  req: Request,
  product: FeedbackProduct | null,
  result: Record<string, string>
) {
  return NextResponse.redirect(new URL(feedbackPath(product, result), req.url), 303);
}

export async function POST(req: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  const role = authError ? "member" : await getMembershipRole(supabase, user);
  if (!user || !hasPermission(role, "manage_users")) {
    return redirectToFeedback(req, null, { error: "forbidden" });
  }

  const form = await req.formData();
  const product = parseFeedbackProduct(form.get("app"));
  const feedbackId = form.get("feedbackId")?.toString();
  if (!feedbackId) {
    return redirectToFeedback(req, product, { error: "invalid" });
  }
  const { data, error } = await serviceRole
    .from("feedback")
    .delete()
    .eq("id", feedbackId)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not delete feedback", error);
    return redirectToFeedback(req, product, { error: "delete" });
  }
  if (!data) {
    return redirectToFeedback(req, product, { error: "notfound" });
  }
  if (
    !(await writeAdminAuditEvent(serviceRole, {
      actorId: user.id,
      action: "feedback.deleted",
      targetType: "feedback",
      targetId: feedbackId,
    }))
  ) {
    return redirectToFeedback(req, product, { error: "audit" });
  }

  revalidatePath("/admin/feedback");

  return redirectToFeedback(req, product, { deleted: "1" });
}
