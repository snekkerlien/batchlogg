"use client";

import { useState } from "react";
import Link from "next/link";
import * as ui from "@/app/admin/styles";

interface Restriction {
  user_id: string;
  restriction_type: "mute" | "ban";
  starts_at: string;
  ends_at: string | null;
  reason: string | null;
  created_by: string | null;
  username: string;
  administrator: string | null;
}

export default function RestrictionList({
  initialRestrictions,
}: {
  initialRestrictions: Restriction[];
}) {
  const [restrictions, setRestrictions] = useState(initialRestrictions);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function removeRestriction(restriction: Restriction) {
    const key = `${restriction.user_id}:${restriction.restriction_type}`;
    if (busyKey) return;
    setBusyKey(key);
    setError("");
    try {
      const response = await fetch("/api/admin/restrictions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          userId: restriction.user_id,
          type: restriction.restriction_type,
        }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not remove restriction");
      setRestrictions((current) =>
        current.filter(
          (item) =>
            item.user_id !== restriction.user_id ||
            item.restriction_type !== restriction.restriction_type
        )
      );
    } catch (removeError) {
      console.error("Could not remove user restriction", removeError);
      setError(
        removeError instanceof Error
          ? removeError.message
          : "Could not remove restriction."
      );
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section aria-label="Active user restrictions">
      {error && <p role="alert" className={ui.alert}>{error}</p>}
      {restrictions.length === 0 ? (
        <p className={ui.empty}>There are no active mutes or bans.</p>
      ) : (
        <ul className={ui.list}>
          {restrictions.map((restriction) => {
            const key = `${restriction.user_id}:${restriction.restriction_type}`;
            const muted = restriction.restriction_type === "mute";
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/users/${restriction.user_id}`}
                      className="font-semibold underline-offset-4 hover:underline"
                    >
                      {restriction.username}
                    </Link>
                    <span className={`${ui.badge} ${muted ? ui.tones.amber : ui.tones.red}`}>
                      {muted ? "Muted" : "Banned from changes"}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-white/75">
                    {restriction.ends_at
                      ? `Until ${new Date(restriction.ends_at).toLocaleString("en-GB")}`
                      : "Indefinitely"}
                  </p>
                  <p className="mt-1 text-sm text-white/55">
                    Started {new Date(restriction.starts_at).toLocaleString("en-GB")}
                    {restriction.administrator && ` · Applied by ${restriction.administrator}`}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-white/75">
                    Reason: {restriction.reason || "No reason recorded."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void removeRestriction(restriction)}
                  disabled={busyKey !== null}
                  className={ui.button}
                >
                  {busyKey === key ? "Removing…" : muted ? "Unmute" : "Unban"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
