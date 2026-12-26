import type { BugDetails } from "./report";

export type BugReportRow = {
  id: string;
  created_at: string;
  user_id: string | null;
  fingerprint: string;
  comment: string | null;
  details: BugDetails;
  status: "open" | "fixed";
  read_at: string | null;
};

export type BugGroup = {
  fingerprint: string;
  latest: BugReportRow;
  reports: BugReportRow[];
  open: boolean;
  /** Reported again after it was marked as fixed. */
  returned: boolean;
  isNew: boolean;
};

/** One group for each problem, open ones first and then the latest. Rows must be newest first. */
export function groupBugReports(rows: BugReportRow[]): BugGroup[] {
  const byProblem = new Map<string, BugReportRow[]>();
  for (const row of rows) byProblem.set(row.fingerprint, [...(byProblem.get(row.fingerprint) ?? []), row]);
  return [...byProblem.entries()]
    .map(([fingerprint, reports]) => {
      const open = reports.some((report) => report.status === "open");
      return {
        fingerprint,
        latest: reports[0],
        reports,
        open,
        returned: open && reports.some((report) => report.status === "fixed"),
        isNew: reports.some((report) => !report.read_at),
      };
    })
    .sort((left, right) =>
      Number(right.open) - Number(left.open) || right.latest.created_at.localeCompare(left.latest.created_at)
    );
}
