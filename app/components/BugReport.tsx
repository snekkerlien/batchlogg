"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createBugDetails } from "@/lib/bugReports/recorder";
import { BUG_COMMENT_MAX_LENGTH, describeBug, type BugDetails, type BugKind } from "@/lib/bugReports/report";

/** Lets the visitor send what went wrong. Texts come from `t`, since the whole-site error page has no language. */
export default function BugReport({ kind, error, t }: {
  kind: BugKind;
  error?: Error & { digest?: string };
  t: (text: string) => string;
}) {
  const [details, setDetails] = useState<BugDetails | null>(null);
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<"" | "sending" | "sent" | "failed" | "limited">("");
  const commentRef = useRef<HTMLTextAreaElement>(null);

  // Collected at once, so it shows how things were when the error happened.
  useEffect(() => {
    setDetails(createBugDetails(kind, error));
    setStatus("");
  }, [kind, error]);

  useEffect(() => {
    if (open) commentRef.current?.focus();
  }, [open]);

  async function send(event: FormEvent) {
    event.preventDefault();
    setStatus("sending");
    try {
      const response = await fetch("/api/bug-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ details, comment }),
      });
      setStatus(response.ok ? "sent" : response.status === 429 ? "limited" : "failed");
    } catch (sendError) {
      console.error("Could not send the bug report", sendError);
      setStatus("failed");
    }
  }

  if (!details) return null;
  if (status === "sent") {
    return <p role="status" className="mt-6 text-green-300">{t("Thank you! The report was sent.")}</p>;
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-5 min-h-11 px-3 text-sm text-white/75 underline underline-offset-4 transition hover:text-white"
      >
        {t("Report this problem")}
      </button>
    );
  }
  return (
    <form onSubmit={send} className="mt-6 border-t border-white/10 pt-5 text-left">
      <label htmlFor="bug-comment" className="font-semibold">{t("What were you doing when it happened? (optional)")}</label>
      <textarea
        ref={commentRef}
        id="bug-comment"
        rows={3}
        maxLength={BUG_COMMENT_MAX_LENGTH}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        className="mt-2 w-full rounded-lg border border-white/20 bg-black/40 p-3 text-base"
      />
      <p className="mt-2 text-sm text-white/65">
        {t("We also get the error, the page, your last steps on the site, your browser and, if you are signed in, which account you use.")}
      </p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer py-2 text-white/75">{t("See what is sent")}</summary>
        <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-3 text-xs text-white/70">
          {describeBug(details)}
        </pre>
      </details>
      {(status === "failed" || status === "limited") && (
        <p role="alert" className="mt-3 text-sm text-amber-200">
          {status === "limited"
            ? t("You have sent several reports recently. Please try again later.")
            : t("Could not send the report. Please try again.")}
        </p>
      )}
      <button
        disabled={status === "sending"}
        className="mt-4 min-h-11 w-full rounded-lg border border-white/20 bg-white/10 px-5 py-2 font-semibold transition hover:bg-white/20 disabled:opacity-60"
      >
        {status === "sending" ? t("Sending…") : t("Send report")}
      </button>
    </form>
  );
}
