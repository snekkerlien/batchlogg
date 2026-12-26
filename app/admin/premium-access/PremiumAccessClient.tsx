"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { membershipLabel } from "@/lib/auth/membership";
import type { PremiumAccessSource } from "@/lib/auth/permissions";
import * as ui from "@/app/admin/styles";

export type PremiumAccessUser = {
  id: string;
  username: string;
  email: string;
  membership_status: string;
  account_tier: string;
  premium_grant_source: string | null;
  stripe_subscription_status: string | null;
  stripe_current_period_end: string | null;
  sources: PremiumAccessSource[];
};

const SOURCE_LABELS: Record<PremiumAccessSource, string> = {
  manual: "Manual grant",
  subscription: "Subscription",
  role: "Role-based",
};

const FILTERS: Array<{ value: PremiumAccessSource | "all"; label: string }> = [
  { value: "all", label: "All access" },
  { value: "manual", label: "Manual grant" },
  { value: "subscription", label: "Subscription-based" },
  { value: "role", label: "Role-based" },
];

export default function PremiumAccessClient({
  users,
}: {
  users: PremiumAccessUser[];
}) {
  const [sourceFilter, setSourceFilter] = useState<
    PremiumAccessSource | "all"
  >("all");
  const [search, setSearch] = useState("");

  const counts = useMemo(
    () => ({
      all: users.length,
      manual: users.filter((user) => user.sources.includes("manual")).length,
      subscription: users.filter((user) =>
        user.sources.includes("subscription")
      ).length,
      role: users.filter((user) => user.sources.includes("role")).length,
    }),
    [users]
  );
  const visibleUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return users
      .filter(
        (user) =>
          sourceFilter === "all" || user.sources.includes(sourceFilter)
      )
      .filter(
        (user) =>
          !query ||
          user.username.toLocaleLowerCase().includes(query) ||
          user.email.toLocaleLowerCase().includes(query)
      )
      .sort((a, b) => a.username.localeCompare(b.username));
  }, [search, sourceFilter, users]);

  return (
    <section aria-label="Premium access users">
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
      <div role="group" aria-label="Filter by access source" className="mb-6 mt-4 flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.value}
            type="button"
            aria-pressed={sourceFilter === filter.value}
            onClick={() => setSourceFilter(filter.value)}
            className={ui.pill(sourceFilter === filter.value)}
          >
            {filter.label}
            <span className="text-xs tabular-nums text-white/60">{counts[filter.value]}</span>
          </button>
        ))}
      </div>

      {visibleUsers.length === 0 ? (
        <p className={ui.empty}>
          {users.length === 0
            ? "No users currently have Premium access."
            : "No Premium users match this filter."}
        </p>
      ) : (
        <ul className={ui.list}>
          {visibleUsers.map((user) => (
            <li key={user.id} className="px-4 py-4 md:flex md:items-center md:gap-6 md:px-5">
              <div className="min-w-0 flex-1">
                <Link
                  href={`/admin/users/${encodeURIComponent(user.id)}`}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  {user.username}
                </Link>
                <span className="ml-2 text-sm text-white/60">{membershipLabel(user.membership_status)}</span>
                <p className="break-all text-sm text-white/70">{user.email || "No email"}</p>
                {(user.premium_grant_source === "stripe" || user.stripe_current_period_end) && (
                  <p className="mt-1 text-sm text-white/60">
                    {user.premium_grant_source === "stripe" &&
                      `Subscription: ${user.stripe_subscription_status || "Unknown"}`}
                    {user.premium_grant_source === "stripe" && user.stripe_current_period_end && " · "}
                    {user.stripe_current_period_end &&
                      `Period ends ${new Date(user.stripe_current_period_end).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "Europe/Oslo" })}`}
                  </p>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5 md:mt-0 md:max-w-[50%] md:justify-end">
                {user.sources.map((source) => (
                  <span key={source} className={`${ui.badge} ${ui.tones.green}`}>
                    {SOURCE_LABELS[source]}
                    {source === "manual" &&
                      user.premium_grant_source !== "manual" &&
                      " (source not recorded)"}
                    {source === "role" &&
                      ` (${membershipLabel(user.membership_status)})`}
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-sm text-white/55">
        An account can qualify through more than one source. Subscription status
        is shown for Stripe-linked grants; access follows the current account
        tier and role.
      </p>
    </section>
  );
}
