import Link from "next/link";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { groupBugReports, type BugReportRow } from "@/lib/bugReports/groups";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import BugReportList from "./BugReportList";

const MAX_REPORTS = 500;
const ERRORS: Record<string, string> = {
  forbidden: "You do not have permission to manage bug reports.",
  audit: "The change was made, but it could not be added to the audit log.",
};

export default async function BugReportsPage({ searchParams }: { searchParams?: { error?: string } }) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !hasPermission(await getMembershipRole(supabase, user), "manage_users")) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 text-white">
        <div className="rounded-xl border border-red-500/30 bg-black/60 p-8 text-center backdrop-blur-md">
          <h1 className="text-2xl font-bold text-red-300">Access denied</h1>
          <p className="mt-2 text-white/70">This page is only available to administrators.</p>
          <Link href="/" className="mt-6 inline-block rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold transition hover:bg-white/20">
            Go to main site
          </Link>
        </div>
      </main>
    );
  }

  const { data, error } = await serviceRole
    .from("bug_reports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(MAX_REPORTS);
  if (error) console.error("Could not load bug reports", error);
  const rows = (data ?? []) as BugReportRow[];

  const userIds = [...new Set(rows.flatMap((row) => (row.user_id ? [row.user_id] : [])))];
  const unread = rows.filter((row) => !row.read_at).map((row) => row.id);
  const [profiles, read] = await Promise.all([
    userIds.length ? serviceRole.from("profiles").select("id, username").in("id", userIds) : { data: [], error: null },
    // Only what is shown counts as read.
    unread.length
      ? serviceRole.from("bug_reports").update({ read_at: new Date().toISOString() }).in("id", unread)
      : { error: null },
  ]);
  if (profiles.error) console.error("Could not load who sent the bug reports", profiles.error);
  if (read.error) console.error("Could not mark bug reports as read", read.error);
  const usernames = new Map((profiles.data ?? []).map((profile) => [profile.id as string, profile.username as string]));

  return (
    <main className="min-h-screen px-4 py-12 text-white sm:px-6">
      <div className="relative mx-auto max-w-4xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-10 sm:pt-16">
        <div className="absolute left-4 top-2 z-40 sm:top-4"><BackButton /></div>
        <div className="absolute right-4 top-2 z-40 sm:top-4"><MenuOverlay current="admin" /></div>
        <PageHeading title="Bug reports" subtitle="Sent from the error pages. Reports about the same problem are shown together." />
        {searchParams?.error && (
          <p role="alert" className="mb-5 rounded-lg border border-red-400/30 bg-red-900/20 p-3 text-sm text-red-200">
            {ERRORS[searchParams.error] ?? "The change could not be saved."}
          </p>
        )}
        {error ? (
          <p role="alert" className="text-center text-red-300">Could not load bug reports: {error.message}</p>
        ) : (
          <BugReportList groups={groupBugReports(rows)} usernames={usernames} />
        )}
        {rows.length === MAX_REPORTS && (
          <p className="mt-5 text-center text-sm text-white/55">Only the latest {MAX_REPORTS} reports are shown.</p>
        )}
      </div>
    </main>
  );
}
