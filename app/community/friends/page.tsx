"use client";

import PageLoading from "@/app/components/PageLoading";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { translateCommunityError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

interface Person {
  id: string;
  username: string;
  avatar_url?: string | null;
}

interface FriendData {
  allowFriendRequests: boolean;
  friends: (Person & { created_at: string })[];
  incoming: { id: string; person: Person }[];
  outgoing: { id: string; person: Person }[];
  blocked: Person[];
  discoverable: Person[];
}

export default function FriendsPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const [data, setData] = useState<FriendData | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pendingAction, setPendingAction] = useState<{
    action: "remove" | "block";
    person: Person;
  } | null>(null);

  const load = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabaseBrowser.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) {
      router.replace("/auth/login");
      return;
    }
    const response = await fetch("/api/community/friends", {
      cache: "no-store",
      credentials: "include",
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || t("Could not load friends"));
    setData(result);
  }, [router, t]);

  useEffect(() => {
    load()
      .catch((loadError) => {
        console.error("Could not load community friends", loadError);
        setError(t("Could not load friends and requests."));
      })
      .finally(() => setLoading(false));
  }, [load, t]);

  async function perform(action: string, values: Record<string, unknown> = {}) {
    setBusyId(String(values.userId || values.requestId || action));
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/community/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action, ...values }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("Could not complete action"));
      setSuccess(
        action === "request"
          ? t("Friend request sent.")
          : action === "privacy"
            ? t("Friend request privacy saved.")
            : t("Updated.")
      );
      await load();
      return true;
    } catch (actionError) {
      console.error("Could not update community friends", actionError);
      setError(actionError instanceof Error ? actionError.message : t("Could not complete action."));
      return false;
    } finally {
      setBusyId("");
    }
  }

  const discoverable = (data?.discoverable ?? []).filter((person) =>
    person.username.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return (
      <PageLoading as="main" className="flex min-h-screen items-center justify-center text-white">
        {t("Loading friends…")}
      </PageLoading>
    );
  }

  return (
    <main className="min-h-screen px-6 py-12 text-white">
      <div className="relative mx-auto w-full max-w-3xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-4 z-40">
          <BackButton />
        </div>
        <div className="absolute right-4 top-4 z-40">
          <MenuOverlay current="friends" />
        </div>
        <PageHeading
          title={t("Friends")}
          subtitle={t("Manage friend requests, find brewers, and control who can contact you.")}
        />
        {error && <p role="alert" className="mb-4 text-sm text-amber-300">{translateCommunityError(error, t)}</p>}
        {success && <p role="status" className="mb-4 text-sm text-green-300">{success}</p>}

        {data && (
          <div className="mb-8 flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-sm">
              <strong className="block">{t("Accept friend requests")}</strong>
              <span className="text-white/60">
                {t("Turn this off to stop new requests and remove yourself from the Find brewers list.")}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={data.allowFriendRequests}
              aria-label={t("Accept friend requests")}
              disabled={busyId === "privacy"}
              onClick={() =>
                perform("privacy", {
                  allowFriendRequests: !data.allowFriendRequests,
                })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900 disabled:cursor-wait disabled:opacity-50 ${
                data.allowFriendRequests
                  ? "border-green-500 bg-green-600"
                  : "border-white/20 bg-zinc-700"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  data.allowFriendRequests ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        )}

        <section className="mb-8">
          <h2 className="mb-3 text-xl font-semibold text-green-300">
            {t("Incoming requests")} {data?.incoming.length ? `(${data.incoming.length})` : ""}
          </h2>
          {data?.incoming.length ? (
            <ul className="space-y-2">
              {data.incoming.map(({ id, person }) => (
                <li key={id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2 sm:gap-3 sm:p-3">
                  <PersonLink person={person} />
                  <div className="flex gap-1 sm:gap-2">
                    <button
                      type="button"
                      disabled={!!busyId}
                      onClick={() => perform("respond", { requestId: id, reason: "accept" })}
                      title={t("Accept")}
                      className="rounded-lg bg-green-700 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm font-semibold hover:bg-green-600 disabled:opacity-50"
                    >
                      <span className="hidden sm:inline">{t("Accept")}</span>
                      <span className="sm:hidden">✓</span>
                    </button>
                    <button
                      type="button"
                      disabled={!!busyId}
                      onClick={() => perform("respond", { requestId: id, reason: "decline" })}
                      title={t("Decline")}
                      className="rounded-lg border border-white/20 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      <span className="hidden sm:inline">{t("Decline")}</span>
                      <span className="sm:hidden">✕</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-white/55">{t("No incoming requests.")}</p>}
        </section>

        <section className="mb-8">
          <h2 className="mb-3 text-xl font-semibold text-green-300">{t("Your friends")}</h2>
          {data?.friends.length ? (
            <ul className="space-y-2">
              {data.friends.map((person) => (
                <li key={person.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2 sm:gap-3 sm:p-3">
                  <PersonLink person={person} />
                  <div className="flex gap-1 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => router.push(`/community/messages?peer_id=${person.id}`)}
                      title={t("Message")}
                      className="rounded-lg border border-green-500/40 bg-green-800/50 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm font-semibold hover:bg-green-700"
                    >
                      <span className="hidden sm:inline">{t("Message")}</span>
                      <span className="sm:hidden">💬</span>
                    </button>
                    <button
                      type="button"
                      disabled={!!busyId}
                      onClick={() => setPendingAction({ action: "remove", person })}
                      title={t("Unfriend")}
                      className="rounded-lg border border-white/20 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm hover:bg-white/10 disabled:opacity-50"
                    >
                      <span className="hidden sm:inline">{t("Unfriend")}</span>
                      <span className="sm:hidden">🚷</span>
                    </button>
                    <button
                      type="button"
                      disabled={!!busyId}
                      onClick={() => setPendingAction({ action: "block", person })}
                      title={t("Block")}
                      className="rounded-lg border border-red-500/30 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm text-red-200 hover:bg-red-950/50 disabled:opacity-50"
                    >
                      <span className="hidden sm:inline">{t("Block")}</span>
                      <span className="sm:hidden">🚫</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-white/55">{t("No friends yet.")}</p>}
        </section>

        <section className="mb-8">
          <h2 className="mb-3 text-xl font-semibold text-green-300">{t("Sent requests")}</h2>
          {data?.outgoing.length ? (
            <ul className="space-y-2">
              {data.outgoing.map(({ id, person }) => (
                <li key={id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2 sm:gap-3 sm:p-3">
                  <PersonLink person={person} />
                  <button
                    type="button"
                    disabled={!!busyId}
                    onClick={() => perform("cancel", { requestId: id })}
                    title={t("Cancel request")}
                    className="rounded-lg border border-white/20 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm hover:bg-white/10 disabled:opacity-50"
                  >
                    <span className="hidden sm:inline">{t("Cancel request")}</span>
                    <span className="sm:hidden">✕</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-white/55">{t("No sent requests.")}</p>}
        </section>

        <section className="mb-8">
          <h2 className="mb-3 text-xl font-semibold text-green-300">{t("Find brewers")}</h2>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search public members")}
            className="mb-3 w-full rounded-lg border border-white/20 bg-black/40 p-3"
          />
          <ul className="space-y-2">
            {discoverable.slice(0, 50).map((person) => (
              <li key={person.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2 sm:gap-3 sm:p-3">
                <PersonLink person={person} />
                <button
                  type="button"
                  disabled={!!busyId}
                  onClick={() => perform("request", { userId: person.id })}
                  title={t("Add friend")}
                  className="rounded-lg border border-white/20 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm font-semibold hover:bg-white/10 disabled:opacity-50"
                >
                  <span className="hidden sm:inline">{t("Add friend")}</span>
                  <span className="sm:hidden">➕</span>
                </button>
              </li>
            ))}
            {discoverable.length === 0 && (
              <li className="py-3 text-center text-sm text-white/55">{t("No members found.")}</li>
            )}
          </ul>
        </section>

        <section>
          <h2 className="mb-3 text-xl font-semibold text-green-300">{t("Blocked users")}</h2>
          {data?.blocked.length ? (
            <ul className="space-y-2">
              {data.blocked.map((person) => (
                <li key={person.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 p-2 sm:gap-3 sm:p-3">
                  <PersonLink person={person} />
                  <button
                    type="button"
                    disabled={!!busyId}
                    onClick={() => perform("unblock", { userId: person.id })}
                    title={t("Unblock")}
                    className="rounded-lg border border-white/20 px-1.5 py-0.5 text-xs sm:px-3 sm:py-2 sm:text-sm hover:bg-white/10 disabled:opacity-50"
                  >
                    <span className="hidden sm:inline">{t("Unblock")}</span>
                    <span className="sm:hidden">✓</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-white/55">{t("No blocked users.")}</p>}
        </section>
      </div>
      <ConfirmDialog
        open={pendingAction !== null}
        title={pendingAction?.action === "block" ? t("Block this user?") : t("Unfriend this user?")}
        message={
          pendingAction?.action === "block"
            ? `${pendingAction.person.username} ${t("will be removed from your friends, and neither of you will be able to message or send friend requests to the other.")}`
            : `${t("Remove")} ${pendingAction?.person.username} ${t("from your friends? Your conversation history will be kept, but messaging stops until you become friends again.")}`
        }
        confirmLabel={pendingAction?.action === "block" ? t("Block user") : t("Unfriend")}
        onConfirm={async () => {
          if (!pendingAction) return false;
          return perform(pendingAction.action, { userId: pendingAction.person.id });
        }}
        onCancel={() => setPendingAction(null)}
      />
    </main>
  );
}

function PersonLink({ person }: { person: Person }) {
  return (
    <Link href={`/members/${encodeURIComponent(person.username)}`} className="flex min-w-0 items-center gap-1 sm:gap-3">
      <Image
        src={person.avatar_url || "/default-avatar.webp"}
        alt=""
        width={40}
        height={40}
        sizes="40px"
        unoptimized
        className="h-10 w-10 shrink-0 rounded-full border border-white/20 object-cover"
      />
      <span className="font-medium">{person.username}</span>
    </Link>
  );
}
