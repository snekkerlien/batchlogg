"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Choices = { friends: { id: string; username: string }[]; placesLeft: number; hasPremium: boolean };

/** Lets the host invite friends at any time, also after the Brew Day has started or ended. */
export default function InviteFriends({ eventId, ended, onInvited }: {
  eventId: string;
  ended: boolean;
  onInvited: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const url = `/api/brew-days/${encodeURIComponent(eventId)}/invitations`;

  async function show() {
    setOpen(true);
    setChoices(null);
    setSelected([]);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, { cache: "no-store", credentials: "include" });
      const result: Choices & { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error);
      setChoices(result);
    } catch (loadError) {
      console.error("Could not load friends to invite", loadError);
      setError(t("Could not load friends."));
    }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteeIds: selected }),
      });
      const result: { error?: string; notificationWarning?: boolean } = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save Brew Day invitations");
      setOpen(false);
      setNotice(t(result.notificationWarning
        ? "Your friends were invited, but some notifications could not be sent."
        : "Your friends were invited."));
      await onInvited();
    } catch (inviteError) {
      console.error("Could not invite friends to the Brew Day", inviteError);
      setError(inviteError instanceof Error ? t(inviteError.message) : t("Could not save Brew Day invitations"));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <div className="mt-4 border-t border-white/10 pt-4">
        {notice && <p role="status" className="mb-3 text-sm text-green-200">{notice}</p>}
        <button
          type="button"
          onClick={() => void show()}
          className="min-h-11 w-full rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/20"
        >
          {t("Invite friends")}
        </button>
      </div>
    );
  }

  const full = choices !== null && selected.length >= choices.placesLeft;
  return (
    <form onSubmit={invite} aria-label={t("Invite friends")} className="mt-4 space-y-3 border-t border-white/10 pt-4">
      {!choices ? (
        !error && <p role="status" className="text-sm text-white/60">{t("Loading…")}</p>
      ) : choices.friends.length === 0 ? (
        <p className="text-sm text-white/60">{t("There are no more friends to invite.")}</p>
      ) : (
        <>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">
              {t("Invite friends")} ({selected.length}/{choices.placesLeft})
            </legend>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-white/10 p-2">
              {choices.friends.map((friend) => {
                const checked = selected.includes(friend.id);
                return (
                  <label key={friend.id} className="flex min-h-10 items-center gap-2 rounded px-2 hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!checked && full}
                      onChange={() => setSelected(checked ? selected.filter((id) => id !== friend.id) : [...selected, friend.id])}
                      className="size-4 shrink-0 accent-green-500"
                    />
                    <span className="min-w-0 break-words text-sm">{friend.username}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {full && !choices.hasPremium && (
            <p className="text-xs text-white/65">
              {t("The free plan includes up to 3 friends per Brew Day.")}{" "}
              <Link href="/premium" className="text-green-200 underline">{t("See Premium plan")}</Link>
            </p>
          )}
          {ended && (
            <p className="text-xs text-white/65">
              {t("This Brew Day has ended, so your friends can read what was shared but not add to it.")}
            </p>
          )}
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
      <div className="flex gap-2">
        {choices && choices.friends.length > 0 && (
          <button
            disabled={saving || selected.length === 0}
            className="min-h-11 flex-1 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? t("Inviting…") : t("Send invitations")}
          </button>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => setOpen(false)}
          className="min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-50"
        >
          {t("Close")}
        </button>
      </div>
    </form>
  );
}
