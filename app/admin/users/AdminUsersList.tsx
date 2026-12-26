"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { membershipLabel } from "@/lib/auth/membership";
import { planTierLabel, type PlanTier } from "@/lib/auth/plan";
import * as ui from "@/app/admin/styles";

type AdminUser = {
  id: string;
  email: string | undefined;
  created_at: string;
  username: string;
  avatar_url: string | null;
  is_public: boolean;
  membership_status: string;
  account_tier: PlanTier;
};

export default function AdminUsersList({ users }: { users: AdminUser[] }) {
  const [search, setSearch] = useState("");
  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return users;

    return users.filter(
      (user) =>
        user.username.toLocaleLowerCase().includes(query) ||
        (user.email ?? "").toLocaleLowerCase().includes(query)
    );
  }, [search, users]);

  return (
    <section aria-label="User accounts">
      <label className={ui.fieldLabel}>
        Search users
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Username or email"
          className={`${ui.field} mt-1`}
        />
      </label>
      <p aria-live="polite" className="mb-3 mt-4 text-sm text-white/60">
        {filteredUsers.length} of {users.length} users
      </p>
      {filteredUsers.length === 0 ? (
        <p className={ui.empty}>
          {users.length === 0 ? "No users found." : "No users match your search."}
        </p>
      ) : (
        <ul className={ui.list}>
          {filteredUsers.map((user) => (
            <li key={user.id}>
              <Link
                href={`/admin/users/${user.id}`}
                className="group flex items-center gap-4 px-4 py-3 transition hover:bg-white/[0.06]"
              >
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt=""
                    loading="lazy"
                    className="h-11 w-11 shrink-0 rounded-full border border-white/20 object-cover"
                  />
                ) : (
                  <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/30 font-semibold text-green-300">
                    {/^\w/.test(user.username) ? user.username[0].toUpperCase() : "?"}
                  </span>
                )}
                <span className="min-w-0 flex-1 md:flex md:items-center md:gap-4">
                  <span className="block min-w-0 flex-1">
                    <span className="block truncate font-semibold">{user.username}</span>
                    <span className="block break-all text-sm text-white/70">{user.email || "No email"}</span>
                    <span className="block text-sm text-white/55">
                      Created {new Date(user.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" })}
                    </span>
                  </span>
                  <span className="mt-2 flex flex-wrap gap-1.5 md:mt-0 md:max-w-[45%] md:justify-end">
                    <span className={`${ui.badge} ${user.membership_status === "member" ? ui.tones.plain : ui.tones.amber}`}>
                      {membershipLabel(user.membership_status)}
                    </span>
                    <span className={`${ui.badge} ${user.account_tier === "free" ? ui.tones.plain : ui.tones.green}`}>
                      {planTierLabel(user.account_tier)}
                    </span>
                    <span className={`${ui.badge} ${ui.tones.plain}`}>
                      {user.is_public ? "Public profile" : "Private profile"}
                    </span>
                  </span>
                </span>
                <span aria-hidden="true" className="text-white/40 transition group-hover:translate-x-1 group-hover:text-white">›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
