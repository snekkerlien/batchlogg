import type { SupabaseClient } from "@supabase/supabase-js";

const EVIDENCE_BUCKET = "community-report-evidence";

/**
 * Deletes reports, moderation decisions and support messages that are past the time in the privacy
 * policy. The database decides which. Pictures go first, so a failure never leaves one without its report.
 */
export async function deleteExpiredRecords(serviceRole: SupabaseClient): Promise<Record<string, number>> {
  const { data, error } = await serviceRole.rpc("expired_community_reports");
  if (error) throw new Error(`Could not find expired reports: ${error.message}`);
  const reports = (data ?? []) as { id: string; reporter_id: string; attachments: unknown }[];

  const paths = reports.flatMap((report) =>
    (Array.isArray(report.attachments) ? report.attachments : []).filter(
      (path): path is string => typeof path === "string" && path.startsWith(`${report.reporter_id}/`)
    )
  );
  for (let index = 0; index < paths.length; index += 100) {
    const { error: removeError } = await serviceRole.storage
      .from(EVIDENCE_BUCKET)
      .remove(paths.slice(index, index + 100));
    if (removeError) throw new Error(`Could not remove report evidence: ${removeError.message}`);
  }

  const { data: removed, error: deleteError } = await serviceRole.rpc("delete_expired_records", {
    p_report_ids: reports.map((report) => report.id),
  });
  if (deleteError) throw new Error(`Could not delete expired records: ${deleteError.message}`);
  return removed as Record<string, number>;
}
