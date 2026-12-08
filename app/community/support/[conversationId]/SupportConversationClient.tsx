"use client";

import PageLoading from "@/app/components/PageLoading";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { translateFeedbackCategory } from "@/lib/community/feedbackCategory";

type SupportMessage = {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

type SupportConversation = {
  id: string;
  feedbackCategory: string;
  feedbackMessage: string;
  feedbackCreatedAt: string;
  feedbackUsername: string | null;
  submitterId: string;
  viewerIsAdmin: boolean;
  closedAt: string | null;
};

export default function SupportConversationClient({
  conversationId,
}: {
  conversationId: string;
}) {
  const { t, language } = useTranslation();
  const searchParams = useSearchParams();
  const returnTo =
    searchParams.get("return_to") === "/admin/feedback"
      ? "/admin/feedback"
      : "/community/messages";
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [userId, setUserId] = useState("");
  const [messageText, setMessageText] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [error, setError] = useState("");
  const statusRevision = useRef(0);

  const loadConversation = useCallback(async (
    before?: string,
    preserveExisting = false
  ) => {
    const revision = statusRevision.current;
    const cursor = before ? `&before=${encodeURIComponent(before)}` : "";
    const [sessionResult, response] = await Promise.all([
      supabaseBrowser.auth.getSession(),
      fetch(
        `/api/community/support?conversation_id=${encodeURIComponent(conversationId)}${cursor}`,
        { cache: "no-store", credentials: "include" }
      ),
    ]);
    if (sessionResult.error) throw sessionResult.error;
    const session = sessionResult.data.session;
    if (!session) {
      window.location.assign("/auth/login");
      return;
    }
    const result: {
      conversation?: SupportConversation;
      messages?: SupportMessage[];
      hasMore?: boolean;
      error?: string;
    } = await response.json();
    if (!response.ok || !result.conversation) {
      throw new Error(result.error || t("Could not load support conversation."));
    }
    setUserId(session.user.id);
    const loadedConversation = result.conversation;
    setConversation((current) =>
      current && revision !== statusRevision.current
        ? { ...loadedConversation, closedAt: current.closedAt }
        : loadedConversation
    );
    setMessages((current) => {
      const loaded = result.messages ?? [];
      if (!preserveExisting && !before) return loaded;
      const merged = new Map(current.map((message) => [message.id, message]));
      for (const message of loaded) merged.set(message.id, message);
      return [...merged.values()].sort(
        (left, right) =>
          new Date(left.created_at).getTime() - new Date(right.created_at).getTime()
      );
    });
    if (before || !preserveExisting) setHasOlderMessages(result.hasMore === true);
  }, [conversationId, t]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void loadConversation()
      .catch((loadError) => {
        console.error("Could not load support conversation", loadError);
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : t("Could not load support conversation.")
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadConversation, t]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadConversation(undefined, true).catch((refreshError) => {
          console.error("Could not refresh support conversation", refreshError);
        });
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [loadConversation]);

  async function loadOlderMessages() {
    const oldestMessage = messages[0];
    if (!oldestMessage || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      await loadConversation(oldestMessage.created_at);
    } catch (loadError) {
      console.error("Could not load older support messages", loadError);
      setError(
        loadError instanceof Error
          ? loadError.message
          : t("Could not load older messages.")
      );
    } finally {
      setLoadingOlder(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!messageText.trim()) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/community/support", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message: messageText }),
      });
      const result: { message?: SupportMessage; error?: string } =
        await response.json();
      if (!response.ok || !result.message) {
        if (response.status === 409 && result.error === "This ticket is closed.") {
          await loadConversation(undefined, true);
          throw new Error(t("This ticket is closed."));
        }
        throw new Error(result.error || t("Could not send support message."));
      }
      setMessages((current) => [...current, result.message!]);
      setMessageText("");
    } catch (sendError) {
      console.error("Could not send support message", sendError);
      setError(
        sendError instanceof Error
          ? sendError.message
          : t("Could not send support message.")
      );
    } finally {
      setSending(false);
    }
  }

  async function updateTicketStatus(closed: boolean) {
    setUpdatingStatus(true);
    setError("");
    statusRevision.current += 1;
    try {
      const response = await fetch("/api/community/support", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, closed }),
      });
      const result: { closedAt?: string | null; error?: string } = await response.json();
      if (!response.ok || (result.closedAt !== null && typeof result.closedAt !== "string")) {
        throw new Error(
          result.error && result.error !== "Could not update ticket status"
            ? result.error
            : t("Could not update ticket status.")
        );
      }
      const closedAt = result.closedAt;
      statusRevision.current += 1;
      setConversation((current) => current ? { ...current, closedAt } : current);
    } catch (statusError) {
      console.error("Could not update ticket status", statusError);
      setError(
        statusError instanceof Error && !(statusError instanceof TypeError) && !(statusError instanceof SyntaxError)
          ? statusError.message
          : t("Could not update ticket status.")
      );
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <main className="min-h-screen px-4 pb-10 pt-12 text-white sm:px-6">
      <div className="relative mx-auto w-full max-w-4xl rounded-xl border border-white/10 bg-black/60 p-5 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-4">
          <BackButton href={returnTo} />
        </div>
        <div className="absolute right-4 top-4">
          <MenuOverlay current="messages" />
        </div>
        <PageHeading title={t("Feedback support")} />
        <p className="mt-4 text-center text-sm text-white/60">
          {t("Support conversation")}
          {conversation?.feedbackCategory ? ` · ${translateFeedbackCategory(conversation.feedbackCategory, t)}` : ""}
        </p>

        {loading ? (
          <PageLoading as="p" role="status" className="py-8 text-center text-white/60">
            {t("Loading support conversation…")}
          </PageLoading>
        ) : error && !conversation ? (
          <p role="alert" className="mt-6 rounded-lg border border-red-400/30 bg-red-950/30 p-4 text-red-200">
            {error}
          </p>
        ) : conversation ? (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                conversation.closedAt ? "bg-white/10 text-white/70" : "bg-green-800/60 text-green-100"
              }`}>
                {conversation.closedAt ? t("Closed ticket") : t("Open ticket")}
              </span>
              {conversation.viewerIsAdmin && (
                <button
                  type="button"
                  disabled={updatingStatus || sending}
                  onClick={() => updateTicketStatus(!conversation.closedAt)}
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-sm font-semibold hover:bg-white/10 disabled:opacity-50"
                >
                  {updatingStatus
                    ? t("Updating…")
                    : conversation.closedAt ? t("Reopen ticket") : t("Close ticket")}
                </button>
              )}
            </div>
            <section className="mt-6 rounded-lg border border-green-300/20 bg-green-500/5 p-4">
              <div className="flex flex-wrap justify-between gap-2 text-sm text-white/60">
                <span>
                  {conversation.viewerIsAdmin
                    ? `${t("Feedback from")} ${conversation.feedbackUsername || t("Member")}`
                    : t("Your feedback")}
                </span>
                <time dateTime={conversation.feedbackCreatedAt}>
                  {new Date(conversation.feedbackCreatedAt).toLocaleString(
                    language === "nb" ? "nb-NO" : "en-GB"
                  )}
                </time>
              </div>
              <p className="mt-3 whitespace-pre-wrap">{conversation.feedbackMessage}</p>
            </section>

            {hasOlderMessages && (
              <button
                type="button"
                onClick={loadOlderMessages}
                disabled={loadingOlder}
                className="mt-5 w-full rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm text-white/75 hover:bg-white/10 disabled:opacity-50"
              >
                {loadingOlder ? t("Loading…") : t("Load older messages")}
              </button>
            )}
            <ol className="mt-5 flex min-h-48 flex-col gap-3">
              {messages.length ? messages.map((message) => {
                const ownMessage = message.sender_id === userId;
                const fromSubmitter = message.sender_id === conversation.submitterId;
                return (
                  <li
                    key={message.id}
                    className={`max-w-[85%] rounded-xl p-3 ${
                      ownMessage ? "self-end bg-green-800/70" : "self-start bg-white/10"
                    }`}
                  >
                    <span className="mb-1 block text-xs text-white/55">
                      {ownMessage
                        ? t("You")
                        : fromSubmitter
                          ? conversation.feedbackUsername || t("Member")
                          : t("Batchlogg support")}
                    </span>
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    <time className="mt-2 block text-right text-xs text-white/55">
                      {new Date(message.created_at).toLocaleString(
                        language === "nb" ? "nb-NO" : "en-GB",
                        { dateStyle: "medium", timeStyle: "short" }
                      )}
                    </time>
                  </li>
                );
              }) : (
                <li className="py-4 text-center text-sm text-white/55">
                  {t("No messages in this support thread yet.")}
                </li>
              )}
            </ol>

            {error && <p role="alert" className="mt-3 text-sm text-red-200">{error}</p>}
            {conversation.closedAt ? (
              <p className="mt-4 border-t border-white/10 pt-4 text-center text-sm text-white/65">
                {t("This ticket is closed. An administrator can reopen it.")}
              </p>
            ) : (
              <form onSubmit={sendMessage} className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row">
                <textarea
                  aria-label={t("Write a message")}
                  value={messageText}
                  onChange={(inputEvent) => setMessageText(inputEvent.target.value)}
                  maxLength={2000}
                  required
                  rows={3}
                  placeholder={t("Write a message…")}
                  className="min-h-20 min-w-0 flex-1 resize-y rounded-lg border border-white/20 bg-black/40 p-3"
                />
                <button
                  type="submit"
                  disabled={sending || updatingStatus || !messageText.trim()}
                  className="min-h-11 self-end rounded-lg border border-green-500/50 bg-green-700 px-4 py-2 font-semibold hover:bg-green-600 disabled:cursor-wait disabled:opacity-50"
                >
                  {sending ? t("Sending…") : t("Send")}
                </button>
              </form>
            )}
          </>
        ) : null}
        <p className="mt-6 text-center text-sm">
          <Link href="/community/messages" className="text-green-200 underline">
            {t("Back to messages")}
          </Link>
        </p>
      </div>
    </main>
  );
}
