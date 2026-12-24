export const dynamic = "force-dynamic";
export const runtime = "nodejs";


import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { writeAdminAuditEvent } from "@/lib/admin/auditLog";
import { feedbackPath, parseFeedbackProduct, type FeedbackProduct } from "@/lib/admin/feedbackFilter";
import { revalidatePath } from "next/cache";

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

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return redirectToFeedback(req, null, { error: "invalid" });
  }
  const product = parseFeedbackProduct(form.get("app"));
  const feedbackId = form.get("feedbackId")?.toString();
  if (!feedbackId) {
    return redirectToFeedback(req, product, { error: "invalid" });
  }

  const { data: feedback, error: fetchError } = await serviceRole
    .from("feedback")
    .select("*")
    .eq("id", feedbackId)
    .single();

  if (fetchError || !feedback) {
    return redirectToFeedback(req, product, { error: "notfound" });
  }

  const { data: roadmapItem, error: roadmapError } = await serviceRole
    .from("roadmap")
    .insert({
      feedback_id: feedback.id,
      user_id: feedback.user_id,
      category: feedback.category,
      message: feedback.message,
      status: "pending",
    })
    .select("id")
    .single();
  if (roadmapError) {
    console.error("Could not add feedback to roadmap", roadmapError);
    return redirectToFeedback(req, product, { error: "roadmap" });
  }

  const { error: feedbackDeleteError } = await serviceRole
    .from("feedback")
    .delete()
    .eq("id", feedbackId);
  if (feedbackDeleteError) {
    console.error("Roadmap item was created but feedback could not be removed", feedbackDeleteError);
    return redirectToFeedback(req, product, { error: "delete" });
  }
  if (
    !(await writeAdminAuditEvent(serviceRole, {
      actorId: user.id,
      action: "feedback.added_to_roadmap",
      targetType: "roadmap_entry",
      targetId: roadmapItem.id,
      details: { feedback_id: feedback.id },
    }))
  ) {
    return redirectToFeedback(req, product, { error: "audit" });
  }

  revalidatePath("/admin/feedback");
  revalidatePath("/admin/roadmap");

  return redirectToFeedback(req, product, { added: "1" });
}
