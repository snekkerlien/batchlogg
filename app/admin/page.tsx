import { supabaseServer } from "../../lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { isFeatureEnabled } from "@/lib/features/toggles";
import Link from "next/link";
import BackButton from "../batch-history/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import AdminMilestones from "./AdminMilestones";
import AdminTools, { type AdminToolGroup } from "./AdminTools";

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
  let bugReportCount: number | null = null;
  let pendingBanAppealCount: number | null = null;
  let pendingCommunityAppealCount: number | null = null;
  let moderationAppealCount: number | null = null;
  let communityWorkCount: number | null = null;
  let businessWorkCount: number | null = null;
  const notificationErrors: string[] = [];

  if (hasPermission(role, "manage_users")) {
    const [bugReportResult, feedbackResult, pendingBanAppealsResult, pendingApplicationsResult, openReviewReportsResult] =
      await Promise.all([
        loadNotificationCount(
          "new bug reports",
          serviceRole
            .from("bug_reports")
            .select("id", { count: "exact", head: true })
            .is("read_at", null)
        ),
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
    bugReportCount = bugReportResult.count;
    feedbackCount = feedbackResult.count;
    pendingBanAppealCount = pendingBanAppealsResult.count;
    notificationErrors.push(...[bugReportResult, feedbackResult, pendingBanAppealsResult, pendingApplicationsResult, openReviewReportsResult]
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

  const canManage = hasPermission(role, "manage_users");
  const canModerate = hasPermission(role, "moderate_community_members");
  const groups: AdminToolGroup[] = [
    {
      title: "People",
      tools: [
        canManage && { href: "/admin/users", title: "Users", text: "Accounts and user details", icon: "users" },
        canManage && { href: "/admin/premium-access", title: "Premium access", text: "Who has Premium, and why", icon: "star" },
        canManage && showBusinessAdmin && {
          href: "/admin/breweries", title: "Business accounts", text: "Applications, access and reviews", icon: "shop",
          count: businessWorkCount,
        },
      ],
    },
    {
      title: "Moderation",
      tools: [
        hasPermission(role, "review_reports") && {
          href: "/admin/community-reports", title: "Community reports", text: "Reported content and history", icon: "flag",
          count: communityWorkCount,
        },
        canModerate && {
          href: "/admin/moderation", title: "Member moderation", text: "Warnings, mutes and appeals", icon: "shield",
          count: moderationAppealCount,
        },
        canManage && { href: "/admin/restrictions", title: "Restrictions", text: "Active mutes and bans", icon: "lock" },
      ],
    },
    {
      title: "Development",
      tools: [
        canManage && {
          href: "/admin/bug-reports", title: "Bug reports", text: "Sent from the error pages", icon: "bug",
          count: bugReportCount,
        },
        canManage && {
          href: "/admin/feedback", title: "Feedback", text: "Suggestions, feedback and refunds", icon: "message",
          count: feedbackCount,
        },
        canManage && { href: "/admin/roadmap?returnTo=%2Fadmin", title: "Roadmap", text: "Planned features and fixes", icon: "map" },
        role === "developer" && { href: "/admin/feature-rollout", title: "Feature rollout", text: "Switch features on and off", icon: "switch" },
      ],
    },
    {
      title: "Site",
      tools: [
        hasPermission(role, "manage_changelog") && { href: "/admin/content", title: "Updates", text: "Changelog and announcements", icon: "megaphone" },
        hasPermission(role, "view_analytics") && { href: "/admin/analytics", title: "Analytics", text: "Account, brewing and page totals", icon: "chart" },
        canManage && { href: "/admin/audit-log", title: "Audit log", text: "What staff have done", icon: "list" },
      ],
    },
  ];

  return (
    <main className="min-h-screen px-4 py-12 text-white sm:px-6">
      <div className="relative mx-auto max-w-5xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-10 sm:pt-16">
        <div className="absolute top-2 left-4 z-40 sm:top-4">
          <BackButton />
        </div>
        <div className="absolute top-2 right-4 z-40 sm:top-4">
          <MenuOverlay current="admin" />
        </div>

        <PageHeading
          title={role === "moderator" ? "Moderator panel" : "Admin panel"}
          subtitle={<>Signed in as <span className="text-white/90">{user?.email}</span></>}
        />

        {notificationErrors.length > 0 && (
          <p role="status" className="mb-6 rounded-lg border border-amber-300/20 bg-amber-950/20 p-3 text-center text-sm text-amber-100/80">
            Some counts could not be loaded: {[...new Set(notificationErrors)].join(", ")}.
          </p>
        )}

        {canManage && <AdminMilestones />}
        <AdminTools groups={groups} complete={notificationErrors.length === 0} />
      </div>
    </main>
  );
}
