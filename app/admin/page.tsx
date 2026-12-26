import { supabaseServer } from "../../lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { isFeatureEnabled } from "@/lib/features/toggles";
import Link from "next/link";
import BackButton from "../batch-history/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import AdminNotificationBadge from "./AdminNotificationBadge";
import AdminMilestones from "./AdminMilestones";

type CountQuery = PromiseLike<{
  count: number | null;
  error: { message: string } | null;
}>;

async function loadNotificationCount(
  label: string,
  query: CountQuery
): Promise<{ count: number | null; error: string | null }> {
  const { count, error } = await query;
  if (error) {
    console.error(`Could not load ${label} admin notification count`, error);
    return { count: null, error: label };
  }
  return { count: count ?? 0, error: null };
}

export default async function AdminPage() {
  const { supabase, serviceRole } = supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const role = await getMembershipRole(supabase, user);
  if (role === "member") {
    return (
      <main className="min-h-screen flex items-center justify-center px-6 text-white">
        <div className="rounded-xl border border-red-500/30 bg-black/60 p-8 text-center backdrop-blur-md">
          <h1 className="text-2xl font-bold text-red-300">Access denied</h1>
          <p className="mt-2 text-white/70">
            This page is only available to administrators.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold hover:bg-white/20"
          >
            Go to main site
          </Link>
        </div>
      </main>
    );
  }

  const [businessEnabled, reviewsEnabled] = role === "developer"
    ? [true, true]
    : await Promise.all([
        isFeatureEnabled(supabase, "business-accounts"),
        isFeatureEnabled(supabase, "brewery-reviews"),
      ]);
  const showBusinessAdmin = businessEnabled && reviewsEnabled;
  let feedbackCount: number | null = null;
  let pendingBanAppealCount: number | null = null;
  let pendingCommunityAppealCount: number | null = null;
  let moderationAppealCount: number | null = null;
  let communityWorkCount: number | null = null;
  let businessWorkCount: number | null = null;
  const notificationErrors: string[] = [];

  if (hasPermission(role, "manage_users")) {
    const [feedbackResult, pendingBanAppealsResult, pendingApplicationsResult, openReviewReportsResult] =
      await Promise.all([
        loadNotificationCount(
          "unread feedback",
          serviceRole
            .from("feedback")
            .select("id", { count: "exact", head: true })
            .is("read_at", null)
            .neq("category", "ban_appeal")
        ),
        loadNotificationCount(
          "pending ban appeals",
          serviceRole
            .from("ban_appeals")
            .select("user_id", { count: "exact", head: true })
            .eq("status", "pending")
        ),
        showBusinessAdmin ? loadNotificationCount(
          "pending business applications",
          serviceRole
            .from("brewery_accounts")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending")
        ) : Promise.resolve({ count: 0, error: null }),
        showBusinessAdmin ? loadNotificationCount(
          "open brewery review reports",
          serviceRole
            .from("brewery_review_reports")
            .select("id", { count: "exact", head: true })
            .in("status", ["open", "under_review"])
        ) : Promise.resolve({ count: 0, error: null }),
      ]);
    feedbackCount = feedbackResult.count;
    pendingBanAppealCount = pendingBanAppealsResult.count;
    notificationErrors.push(...[feedbackResult, pendingBanAppealsResult, pendingApplicationsResult, openReviewReportsResult]
      .flatMap((result) => result.error ? [result.error] : []));
    businessWorkCount =
      pendingApplicationsResult.count === null || openReviewReportsResult.count === null
        ? null
        : pendingApplicationsResult.count + openReviewReportsResult.count;
  }

  if (
    hasPermission(role, "moderate_community_members") ||
    hasPermission(role, "review_reports")
  ) {
    const { count, error } = await loadNotificationCount(
      "pending community moderation appeals",
      serviceRole
        .from("community_report_appeals")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
    );
    if (error) notificationErrors.push(error);
    pendingCommunityAppealCount = count;
  }

  if (hasPermission(role, "moderate_community_members")) {
    if (pendingBanAppealCount !== null || pendingCommunityAppealCount !== null) {
      moderationAppealCount =
        (pendingBanAppealCount ?? 0) + (pendingCommunityAppealCount ?? 0);
    }
  }

  if (hasPermission(role, "review_reports")) {
    const openReportsResult = await loadNotificationCount(
      "open community reports",
      serviceRole
        .from("community_reports")
        .select("id", { count: "exact", head: true })
        .in("status", ["open", "under_review"])
    );
    if (openReportsResult.error) notificationErrors.push(openReportsResult.error);
    communityWorkCount =
      openReportsResult.count === null || pendingCommunityAppealCount === null
        ? null
        : openReportsResult.count + pendingCommunityAppealCount;
  }

  return (
    <main className="min-h-screen px-6 py-12 text-white">
      <div className="relative mx-auto max-w-5xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-10 sm:pt-16">
        <div className="absolute top-2 left-4 z-40 sm:top-4">
          <BackButton />
        </div>
        <div className="absolute top-2 right-4 z-40 sm:top-4">
          <MenuOverlay current="admin" />
        </div>

        <header className="mb-10 text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-green-300">
            Batchlogg
          </p>
          <h1 className="mt-3 text-4xl font-bold text-green-300">
            {role === "moderator" ? "Moderator panel" : "Admin panel"}
          </h1>
          <p className="mt-3 text-white/70">
            {role === "moderator"
            ? "Review community reports, member actions, and moderation appeals."
              : "Manage accounts, access, and community reports."}
          </p>
        </header>

        {notificationErrors.length > 0 && (
          <p role="status" className="mb-6 rounded-lg border border-amber-300/20 bg-amber-950/20 p-3 text-center text-sm text-amber-100/80">
            Some notification counts could not be loaded: {[...new Set(notificationErrors)].join(", ")}.
          </p>
        )}

        {hasPermission(role, "manage_users") && <AdminMilestones />}

        {/* ⭐ Updated grid — no centering hacks */}
        <section
          aria-label="Admin tools"
          className="grid gap-5 md:grid-cols-2"
        >
          {hasPermission(role, "manage_users") && (
            <Link
              href="/admin/users"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Accounts
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Manage users</h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Review accounts and update user details.
              </p>
            </Link>
          )}

          {hasPermission(role, "manage_users") && (
            <Link
              href="/admin/premium-access"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Accounts
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Premium access</h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Review Premium accounts and filter by manual, subscription, or role-based access.
              </p>
            </Link>
          )}

          {hasPermission(role, "manage_users") && showBusinessAdmin && (
            <Link
              href="/admin/breweries"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Business accounts
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Business accounts</h2>
                </div>
                <div className="flex items-center gap-3">
                  {businessWorkCount !== null && <AdminNotificationBadge count={businessWorkCount} />}
                  <span aria-hidden="true" className="text-2xl text-green-300 transition group-hover:translate-x-1">→</span>
                </div>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Review applications, manage complimentary access, and moderate product reviews.
              </p>
            </Link>
          )}

          {hasPermission(role, "manage_users") && (
            <Link
              href="/admin/audit-log"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Security
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Audit log</h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Review recent administrative actions.
              </p>
            </Link>
          )}

          {hasPermission(role, "review_reports") && (
            <Link
              href="/admin/community-reports"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Moderation
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Community reports</h2>
                </div>
                <div className="flex items-center gap-3">
                  {communityWorkCount !== null && <AdminNotificationBadge count={communityWorkCount} />}
                  <span
                    aria-hidden="true"
                    className="text-2xl text-green-300 transition group-hover:translate-x-1"
                  >
                    →
                  </span>
                </div>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Review member reports, inspect reported content, and track
                moderation history.
              </p>
            </Link>
          )}

          {hasPermission(role, "moderate_community_members") && (
            <Link
              href="/admin/moderation"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Moderation
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Member moderation</h2>
                </div>
                <div className="flex items-center gap-3">
                  {moderationAppealCount !== null && <AdminNotificationBadge count={moderationAppealCount} />}
                  <span
                    aria-hidden="true"
                    className="text-2xl text-green-300 transition group-hover:translate-x-1"
                  >
                    →
                  </span>
                </div>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Search members, issue warnings or temporary posting mutes, and review appeals.
              </p>
            </Link>
          )}

          {hasPermission(role, "manage_users") && (
            <Link
              href="/admin/restrictions"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Moderation
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">User restrictions</h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Review active mutes and bans, and restore access.
              </p>
            </Link>
          )}

          {hasPermission(role, "manage_changelog") && (
            <Link
              href="/admin/content"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Site content
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">
                    Updates & announcements
                  </h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Publish release notes and time-bounded announcements for
                members.
              </p>
            </Link>
          )}

          {hasPermission(role, "view_analytics") && (
            <Link
              href="/admin/analytics"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Statistics
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">
                    Community analytics
                  </h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                View privacy-preserving account, brewing, and moderation totals.
              </p>
            </Link>
          )}

          {/* ⭐ Feedback */}
          {hasPermission(role, "manage_users") && (
            <Link
              href="/admin/feedback"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Development
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">
                    Feedback & suggestions
                  </h2>
                </div>
                <div className="flex items-center gap-3">
                  {feedbackCount !== null && <AdminNotificationBadge count={feedbackCount} />}
                  <span
                    aria-hidden="true"
                    className="text-2xl text-green-300 transition group-hover:translate-x-1"
                  >
                    →
                  </span>
                </div>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Read feedback, suggestions and bug reports sent in from
                users.
              </p>
            </Link>
          )}

          {/* ⭐ Roadmap */}
          {hasPermission(role, "manage_users") && (
            <Link
              href="/admin/roadmap?returnTo=%2Fadmin"
              className="group rounded-xl border border-white/10 bg-white/5 p-6 transition hover:border-green-400/40 hover:bg-white/10"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-green-300">
                    Development
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">Roadmap</h2>
                </div>
                <span
                  aria-hidden="true"
                  className="text-2xl text-green-300 transition group-hover:translate-x-1"
                >
                  →
                </span>
              </div>
              <p className="mt-4 leading-relaxed text-white/70">
                Track planned features, improvements, and bug fixes.
              </p>
            </Link>
          )}
        </section>

        <div className="mt-8 rounded-lg border border-white/10 bg-black/30 px-5 py-4 text-sm text-white/60">
          Signed in as{" "}
          <span className="font-medium text-white/80">{user?.email}</span>
        </div>
      </div>
    </main>
  );
}
