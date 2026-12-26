import { createClient, type User } from "@supabase/supabase-js";
import { supabaseServer } from "../../../lib/supabase/supabaseServerFinal";
import { loadAllRows } from "../../../lib/supabase/loadAllRows";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import { normalizePlanTier } from "@/lib/auth/plan";
import AdminUsersList from "./AdminUsersList";
import AdminPage, { AdminDenied } from "@/app/admin/AdminPage";

export const runtime = "nodejs";

export default async function UsersPage() {
  const { supabase } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const role = await getMembershipRole(supabase, user);
  if (!hasPermission(role, "manage_users")) {
    return (
      <AdminDenied>This page is only available to administrators.</AdminDenied>
    );
  }

  // Admin client (bypasser RLS)
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );

  // Hent alle Auth-brukere
  async function loadAuthUsers() {
    const users: User[] = [];
    for (let page = 1; ; page += 1) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      users.push(...data.users);
      if (data.users.length < 1000) return users;
    }
  }

  const [authUsers, profiles] = await Promise.all([
    loadAuthUsers(),
    // Hent alle profiler
    loadAllRows((from, to) =>
      supabaseAdmin
        .from("profiles")
        .select("id, username, avatar_url, is_public, membership_status, account_tier")
        .order("id")
        .range(from, to)
    ),
  ]);
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));

  // Slå sammen Auth + profiles
  const merged = authUsers.map((u) => {
    const profile = profilesById.get(u.id);

    return {
      id: u.id,
      email: u.email,
      created_at: u.created_at,
      username: profile?.username ?? "(no username)",
      avatar_url: profile?.avatar_url ?? null,
      is_public: profile?.is_public ?? false,
      membership_status: profile?.membership_status ?? "member",
      account_tier: normalizePlanTier(profile?.account_tier),
    };
  });

  return (
    <AdminPage width="max-w-4xl" title="Manage users" subtitle="Review accounts and update user details.">

        <AdminUsersList users={merged} />
      </AdminPage>
  );
}
