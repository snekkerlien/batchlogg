import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import RestrictionList from "./RestrictionList";
import AdminPage, { AdminDenied } from "@/app/admin/AdminPage";

export const dynamic = "force-dynamic";

export default async function RestrictionsPage() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const role = await getMembershipRole(supabase, user);
  if (!hasPermission(role, "manage_users")) {
    return (
      <AdminDenied>This page is only available to administrators.</AdminDenied>
    );
  }

  const { data: restrictions, error } = await serviceRole
    .from("user_restrictions")
    .select("user_id, restriction_type, starts_at, ends_at, reason, created_by")
    .is("revoked_at", null)
    .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`)
    .order("starts_at", { ascending: false });
  if (error) console.error("Could not load active user restrictions", error);

  const userIds = [...new Set((restrictions ?? []).map((item) => item.user_id))];
  const profileIds = [
    ...new Set([
      ...userIds,
      ...(restrictions ?? []).flatMap((item) =>
        typeof item.created_by === "string" ? [item.created_by] : []
      ),
    ]),
  ];
  const { data: profiles, error: profilesError } = profileIds.length
    ? await serviceRole.from("profiles").select("id, username").in("id", profileIds)
    : { data: [], error: null };
  if (profilesError) {
    console.error("Could not load restricted member names", profilesError);
  }
  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
  const items = (restrictions ?? []).map((item) => ({
    ...item,
    username: names.get(item.user_id) || item.user_id,
    administrator: item.created_by
      ? names.get(item.created_by) || "Administrator"
      : null,
  }));

  return (
    <AdminPage width="max-w-4xl" title="User restrictions" subtitle="Review active mutes and bans, and restore access when appropriate.">
        {error || profilesError ? (
          <p role="alert" className="text-center text-red-300">
            {error
              ? "Active restrictions could not be loaded."
              : "Restricted user details could not be loaded."}
          </p>
        ) : (
          <RestrictionList initialRestrictions={items} />
        )}
      </AdminPage>
  );
}
