"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import BugReport from "@/app/components/BugReport";
import ErrorCard from "@/app/components/ErrorCard";
import { useTranslation } from "@/lib/i18n/useTranslation";

const RELOADED_KEY = "batchlogg-reloaded-after-update";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();

  useEffect(() => {
    console.error("The page could not be shown", error);
    // A tab that was open during an update asks for files that are gone. A reload gets the new ones.
    if (error.name !== "ChunkLoadError") return;
    try {
      const last = Number(sessionStorage.getItem(RELOADED_KEY));
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
      window.location.reload();
    } catch {
      // Without storage a reload could repeat forever, so the button is used instead.
    }
  }, [error]);

  function tryAgain() {
    if (error.name === "ChunkLoadError") {
      window.location.reload();
      return;
    }
    // Refreshing also runs the parts of the page that are made on the server again.
    startTransition(() => {
      router.refresh();
      reset();
    });
  }

  return (
    <ErrorCard
      title={t("Something went wrong.")}
      text={t("This page could not be shown. Your saved batches and recipes are not affected.")}
      footer={<BugReport kind="crash" error={error} t={t} />}
    >
      <button
        type="button"
        onClick={tryAgain}
        className="min-h-11 rounded-lg border border-green-300/40 bg-green-700 px-5 py-2 font-semibold transition hover:bg-green-600"
      >
        {t("Try again")}
      </button>
    </ErrorCard>
  );
}
