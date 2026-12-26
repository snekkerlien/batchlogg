import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { bugTitle, BUG_COMMENT_MAX_LENGTH, BUG_REPORT_MAX_BYTES, describeBug, parseBugDetails, problemOf } from "@/lib/bugReports/report";
import { sendStaffNotification } from "@/lib/notifications/email";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

// Also for visitors who are not signed in, since errors happen to them too. The database limits how
// many reports can be sent.
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return fail("Forbidden", 403);

  const text = await request.text();
  if (Buffer.byteLength(text) > BUG_REPORT_MAX_BYTES) return fail("The report is too large", 413);
  let body: { details?: unknown; comment?: unknown } | null;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("Invalid report", 400);
  }
  const details = parseBugDetails(body?.details);
  if (!details) return fail("Invalid report", 400);
  const comment = typeof body?.comment === "string"
    ? body.comment.replaceAll("\u0000", "").trim().slice(0, BUG_COMMENT_MAX_LENGTH) || null
    : null;

  const { supabase, serviceRole } = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();

  details.server = { commit: process.env.NEXT_PUBLIC_APP_COMMIT ?? "" };
  if (details.error?.digest) {
    const { data, error } = await serviceRole
      .from("server_errors")
      .select("message, stack")
      .eq("digest", details.error.digest)
      .maybeSingle();
    if (error) console.error("Could not find the server error for a bug report", error);
    if (data) details.server.error = { message: data.message, stack: data.stack ?? "" };
  }

  const fingerprint = createHash("sha256").update(problemOf(details)).digest("hex").slice(0, 12);
  const { count, error: countError } = await serviceRole
    .from("bug_reports")
    .select("id", { count: "exact", head: true })
    .eq("fingerprint", fingerprint)
    .eq("status", "open");
  if (countError) console.error("Could not count reports about the same problem", countError);

  const { error } = await serviceRole
    .from("bug_reports")
    .insert({ user_id: user?.id ?? null, fingerprint, comment, details });
  if (error?.message.includes("rate limit")) return fail("Too many reports", 429);
  if (error) {
    console.error("Could not save a bug report", error);
    return fail("Could not save the report", 503);
  }

  // One email for each problem, not for each report.
  if (count === 0) {
    try {
      await sendStaffNotification(serviceRole, {
        subject: `Bug report: ${bugTitle(details).slice(0, 120)}`,
        text: describeBug(details, comment),
        path: "/admin/bug-reports",
      });
    } catch (notificationError) {
      console.error("The bug report was saved but its email notification failed", notificationError);
    }
  }
  return NextResponse.json({ success: true });
}
