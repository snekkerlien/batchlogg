import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";

const CATEGORY_LABELS: Record<string, string> = {
  suggestion: "Suggestion",
  feedback: "Feedback",
  bug: "Bug report",
};

export default async function AdminFeedbackPage({
  searchParams,
}: {
  searchParams?: { error?: string };
}) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  const role = authError ? "member" : await getMembershipRole(supabase, user);

console.log("SSR SUPABASE URL", process.env.NEXT_PUBLIC_SUPABASE_URL);


  if (!hasPermission(role, "manage_users")) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 text-white">
        <div className="rounded-xl border border-red-500/30 bg-black/60 p-8 text-center backdrop-blur-md">
          <h1 className="text-2xl font-bold text-red-300">Access denied</h1>
          <p className="mt-2 text-white/70">
            This page is only available to administrators.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold transition hover:bg-white/20"
          >
            Go to main site
          </Link>
        </div>
      </main>
    );
  }

  const { error: markReadError } = await serviceRole
    .from("feedback")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null)
    .neq("category", "ban_appeal");
  if (markReadError) {
    console.error("Could not mark feedback notifications as read", markReadError);
  }

  const { data: items, error } = await serviceRole
    .from("feedback")
    .select("id, user_id, username, email, category, message, created_at")
    .neq("category", "ban_appeal")
    .order("created_at", { ascending: false })
    .limit(200);

  return (
    <main className="min-h-screen px-6 py-12 text-white">
      <div className="relative mx-auto mt-12 max-w-4xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-10 sm:pt-16">
        <div className="absolute left-4 top-2 z-40 sm:top-4">
          <BackButton />
        </div>
        <div className="absolute right-4 top-2 z-40 sm:top-4">
          <MenuOverlay current="admin" />
        </div>

        <PageHeading
          title="Feedback"
          subtitle="Suggestions, feedback, and bug reports sent in by members."
        />
        <div className="mb-6 flex justify-center">
          <Link
            href="/admin/roadmap?returnTo=%2Fadmin%2Ffeedback"
            className="inline-flex min-h-11 items-center rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-green-200 hover:bg-white/10"
          >
            Go to roadmap
          </Link>
        </div>

        {markReadError && (
          <p role="alert" className="mb-5 rounded-lg border border-amber-400/30 bg-amber-900/20 p-3 text-sm text-amber-100">
            Feedback loaded, but its notification state could not be updated.
          </p>
        )}

        {searchParams?.error && (
          <p role="alert" className="mb-5 rounded-lg border border-red-400/30 bg-red-900/20 p-3 text-sm text-red-200">
            {searchParams.error === "audit"
              ? "The change was made, but it could not be added to the audit log."
              : searchParams.error === "forbidden"
                ? "You do not have permission to manage feedback."
                : searchParams.error === "notfound"
                  ? "That feedback entry no longer exists."
                  : "The feedback action could not be completed."}
          </p>
        )}

        {error ? (
          <p className="text-center text-red-300">
            Could not load feedback: {error.message}
          </p>
        ) : !items || items.length === 0 ? (
          <p className="text-center text-white/60">No new feedback.</p>
        ) : (
          <ul className="space-y-4">
            {items.map((item) => (
              <li
                key={item.id}
                className="relative rounded-xl border border-white/10 bg-white/5 p-5"
              >
                {/* HEADER */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="rounded-full border border-green-400/30 bg-green-500/10 px-3 py-1 font-semibold text-green-300">
                    {CATEGORY_LABELS[item.category] ?? item.category}
                  </span>

                  <time className="text-white/50">
                    {new Date(item.created_at).toLocaleString("en-GB")}
                  </time>
                </div>

                {/* MESSAGE */}
                <p className="mt-3 whitespace-pre-wrap">{item.message}</p>

                {/* FROM */}
                <p className="mt-3 text-sm text-white/50">
                  From{" "}
                  {item.user_id ? (
                    <Link
                      href={`/admin/users/${item.user_id}`}
                      className="text-white/80 underline"
                    >
                      {item.username ?? item.email ?? item.user_id}
                    </Link>
                  ) : (
                    "unknown"
                  )}
                  {item.email && item.username ? ` (${item.email})` : ""}
                </p>

                <div className="mt-5 flex items-center gap-3 text-sm">
                  {item.user_id && (
                    <Link
                      href={`/community/support?feedback_id=${encodeURIComponent(item.id)}`}
                      className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 font-semibold text-white/85 hover:bg-white/20"
                    >
                      Contact
                    </Link>
                  )}
                  <form action="/api/admin/feedback/add-to-roadmap" method="POST">
                    <input type="hidden" name="feedbackId" value={item.id} />
                    <button
                      className="rounded-lg border border-green-400/40 bg-green-500/10 px-3 py-2 font-semibold text-green-300 hover:bg-green-500/20"
                      title="Add this feedback to the roadmap"
                    >
                      Add to roadmap
                    </button>
                  </form>
                  <form action="/api/admin/feedback/delete" method="POST">
                    <input type="hidden" name="feedbackId" value={item.id} />
                    <button
                      className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 font-semibold text-red-300 hover:bg-red-500/20"
                      title="Delete this feedback"
                    >
                      Delete
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
