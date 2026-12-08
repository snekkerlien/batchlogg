"use client";

import PageLoading from "@/app/components/PageLoading";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function StartSupportConversation() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useTranslation();
  const feedbackId = searchParams.get("feedback_id");
  const requestedReturnTo = searchParams.get("return_to");
  const returnTo =
    requestedReturnTo === "/admin/feedback"
      ? "/admin/feedback"
      : "/community/messages";
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!feedbackId) {
      router.replace("/community/messages");
      return;
    }
    let active = true;
    let timedOut = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15_000);
    setError("");
    void fetch("/api/community/support", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feedbackId }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const result: { conversationId?: string; error?: string } =
          await response.json();
        if (!response.ok || !result.conversationId) {
          throw new Error(result.error || t("Could not start support conversation."));
        }
        if (active) {
          router.replace(
            `/community/support/${encodeURIComponent(result.conversationId)}?return_to=${encodeURIComponent(returnTo)}`
          );
        }
      })
      .catch((startError) => {
        if (active) {
          console.error("Could not start support conversation", startError);
          setError(
            timedOut
              ? t("Starting the support conversation timed out. Please try again.")
              : startError instanceof Error
                ? startError.message
                : t("Could not start support conversation.")
          );
        }
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [feedbackId, retry, returnTo, router, t]);

  return (
    <PageLoading as="main" active={!error} className="flex min-h-screen items-center justify-center px-6 text-white">
      <div className="w-full max-w-lg rounded-xl border border-white/10 bg-black/60 p-6 text-center">
        <h1 className="text-xl font-semibold text-green-200">
          {t("Starting support conversation…")}
        </h1>
        {error && (
          <>
            <p role="alert" className="mt-4 text-sm text-red-200">{error}</p>
            <button
              type="button"
              onClick={() => setRetry((current) => current + 1)}
              className="mt-4 min-h-11 rounded-lg border border-white/20 px-4 py-2 hover:bg-white/10"
            >
              {t("Try again")}
            </button>
          </>
        )}
      </div>
    </PageLoading>
  );
}
