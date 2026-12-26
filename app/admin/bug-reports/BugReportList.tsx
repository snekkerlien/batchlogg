import Link from "next/link";
import { bugTitle, describeBug } from "@/lib/bugReports/report";
import type { BugGroup } from "@/lib/bugReports/groups";
import { updateBugGroup } from "./actions";
import CopyReport from "./CopyReport";

const badge = "rounded-full border px-3 py-1 text-xs font-semibold";
const button = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold transition";
const when = (value: string) =>
  new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" });

function reportText(group: BugGroup) {
  const { details, comment } = group.latest;
  const comments = group.reports.slice(1).flatMap((report) => (report.comment ? [`- ${report.comment}`] : []));
  return [
    describeBug(details, comment),
    `\nReported ${group.reports.length} times, first ${group.reports[group.reports.length - 1].created_at}.`,
    comments.length > 0 ? `\nOther comments:\n${comments.join("\n")}` : "",
  ].join("");
}

export default function BugReportList({ groups, usernames }: {
  groups: BugGroup[];
  usernames: Map<string, string>;
}) {
  if (groups.length === 0) return <p className="py-8 text-center text-white/60">No bug reports. Cheers!</p>;
  return (
    <ul className="space-y-4">
      {groups.map((group) => {
        const { latest, reports } = group;
        const { details } = latest;
        const versions = [...new Set(reports.map((report) => report.details.app.version).filter(Boolean))];
        const people = [...new Set(reports.map((report) => report.user_id))];
        return (
          <li
            key={group.fingerprint}
            className={`rounded-xl border border-white/10 p-5 ${group.open ? "bg-white/5" : "bg-white/[0.02]"}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className={`${badge} ${group.open ? "border-amber-300/40 bg-amber-300/10 text-amber-200" : "border-emerald-300/40 bg-emerald-300/10 text-emerald-200"}`}>
                {group.open ? "Open" : "Fixed"}
              </span>
              {group.returned && <span className={`${badge} border-red-400/40 bg-red-400/10 text-red-200`}>Came back after a fix</span>}
              {group.isNew && <span className={`${badge} border-white/25 bg-white/10 text-white`}>New</span>}
              <span className="ml-auto text-sm text-white/55">
                {reports.length === 1 ? "1 report" : `${reports.length} reports`}
              </span>
            </div>

            <h2 className="mt-3 break-words text-lg font-semibold">{bugTitle(details)}</h2>
            <p className="mt-1 break-all text-sm text-white/60">{details.page}</p>
            <p className="mt-1 text-sm text-white/60">
              Last {when(latest.created_at)}
              {versions.length > 0 && ` · Version ${versions.join(", ")}`}
              {` · ${details.app.type}`}
            </p>
            {details.error?.digest && !details.server?.error && (
              <p className="mt-2 text-sm text-amber-200">
                The error on the server was not saved. Search the Vercel log for {details.error.digest}.
              </p>
            )}

            <ul className="mt-3 space-y-2">
              {reports.filter((report) => report.comment).slice(0, 5).map((report) => (
                <li key={report.id} className="whitespace-pre-wrap break-words border-l-2 border-white/20 pl-3 text-sm">{report.comment}</li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-white/55">
              From{" "}
              {people.slice(0, 5).map((id, index) => (
                <span key={id ?? "visitor"}>
                  {index > 0 && ", "}
                  {id ? <Link href={`/admin/users/${id}`} className="text-white/80 underline">{usernames.get(id) ?? "a member"}</Link> : "a visitor"}
                </span>
              ))}
              {people.length > 5 && ` and ${people.length - 5} more`}
            </p>

            <details className="mt-3">
              <summary className="cursor-pointer py-2 text-sm font-semibold text-white/80">Technical details</summary>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-4 text-xs leading-5 text-white/75">
                {describeBug(details)}
              </pre>
            </details>

            <div className="mt-3 flex flex-wrap gap-2">
              <CopyReport text={reportText(group)} />
              <form action={updateBugGroup}>
                <input type="hidden" name="fingerprint" value={group.fingerprint} />
                <button name="action" value={group.open ? "fix" : "reopen"} className={`${button} border-green-500/50 bg-green-700/50 hover:bg-green-700`}>
                  {group.open ? "Mark as fixed" : "Open again"}
                </button>
              </form>
              <form action={updateBugGroup}>
                <input type="hidden" name="fingerprint" value={group.fingerprint} />
                <button name="action" value="delete" className={`${button} border-red-400/40 bg-red-500/10 text-red-200 hover:bg-red-500/20`}>
                  Delete
                </button>
              </form>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
