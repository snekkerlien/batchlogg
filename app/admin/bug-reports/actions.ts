"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { writeAdminAuditEvent } from "@/lib/admin/auditLog";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

const ACTIONS = { fix: "bug_report.fixed", reopen: "bug_report.reopened", delete: "bug_report.deleted" } as const;

/** Marks every report about a problem as fixed, opens them again, or deletes them. */
export async function updateBugGroup(formData: FormData) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !hasPermission(await getMembershipRole(supabase, user), "manage_users")) {
    redirect("/admin/bug-reports?error=forbidden");
  }

  const action = String(formData.get("action")) as keyof typeof ACTIONS;
  const fingerprint = String(formData.get("fingerprint"));
  if (!Object.hasOwn(ACTIONS, action) || !/^[0-9a-f]{12}$/.test(fingerprint)) {
    redirect("/admin/bug-reports?error=failed");
  }

  const reports = serviceRole.from("bug_reports");
  const { error } = await (action === "delete"
    ? reports.delete().eq("fingerprint", fingerprint)
    : reports.update({ status: action === "fix" ? "fixed" : "open" }).eq("fingerprint", fingerprint));
  if (error) {
    console.error("Could not update bug reports", error);
    redirect("/admin/bug-reports?error=failed");
  }

  const logged = await writeAdminAuditEvent(serviceRole, {
    actorId: user.id,
    action: ACTIONS[action],
    targetType: "bug_report",
    details: { fingerprint },
  });
  revalidatePath("/admin/bug-reports");
  redirect(logged ? "/admin/bug-reports" : "/admin/bug-reports?error=audit");
}
