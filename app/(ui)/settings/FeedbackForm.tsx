"use client";

import { useState } from "react";
import { submitFeedback } from "@/app/actions/feedback";
import { FEEDBACK_MESSAGE_MAX_LENGTH } from "@/lib/community/feedbackLimits";
import { useTranslation } from "@/lib/i18n/useTranslation";

export default function FeedbackForm({
  defaultOpen = false,
}: {
  defaultOpen?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const [product, setProduct] = useState("");
  const [category, setCategory] = useState("suggestion");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setStatus(null);

    try {
      const formData = new FormData();
      formData.set("product", product);
      formData.set("category", category);
      formData.set("message", message);

      const result = await submitFeedback(formData);
      if (result.error) {
        setStatus({ ok: false, text: t("You have sent several messages recently. Please try again later.") });
        return;
      }

      setMessage("");
      setProduct("");
      setOpen(false);
      setStatus({
        ok: true,
        text: result.notificationSent
          ? t("Thanks! Your message was sent.")
          : t("Your message was saved, but the admin email notification could not be sent."),
      });
    } catch (error) {
      console.error("Could not send feedback", error);
      setStatus({ ok: false, text: t("Could not send your message. Please try again.") });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {!open && (
        <button
          type="button"
          onClick={() => {
            setStatus(null);
            setOpen(true);
          }}
          className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
        >
          {t("Feedback & suggestions")}
        </button>
      )}

      {open && (
        <form onSubmit={handleSubmit} className="w-full max-w-md flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-left text-sm">
            {t("What is your message about?")}
            <select
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              required
              className="p-3 text-base rounded bg-black/40 border border-white/20"
            >
              <option value="" disabled>{t("Choose an app")}</option>
              <option value="batchlogg">Batchlogg</option>
              <option value="connect">Batchlogg Connect</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-left text-sm">
            {t("Type of message")}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="p-3 text-base rounded bg-black/40 border border-white/20"
            >
              <option value="suggestion">{t("Suggestion")}</option>
              <option value="feedback">{t("General feedback")}</option>
              <option value="bug">{t("Bug report")}</option>
            </select>
          </label>

          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
            minLength={3}
            maxLength={FEEDBACK_MESSAGE_MAX_LENGTH}
            aria-describedby="feedback-length"
            rows={5}
            placeholder={t("What's on your mind?")}
            className="p-3 rounded bg-black/40 border border-white/20"
          />

          <p
            id="feedback-length"
            className={`-mt-2 text-right text-xs ${message.length >= FEEDBACK_MESSAGE_MAX_LENGTH ? "text-amber-300" : "text-white/50"}`}
          >
            {t("{count} of {max} characters")
              .replace("{count}", String(message.length))
              .replace("{max}", String(FEEDBACK_MESSAGE_MAX_LENGTH))}
          </p>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={sending}
              className="flex-1 px-3 py-2 bg-green-700 hover:bg-green-600 border border-green-500 rounded-lg font-semibold text-sm disabled:opacity-60"
            >
              {sending ? t("Sending…") : t("Send")}
            </button>

            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={sending}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg font-semibold text-sm"
            >
              {t("Cancel")}
            </button>
          </div>
        </form>
      )}

      {status && (
        <p
          role={status.ok ? "status" : "alert"}
          className={`text-center text-sm ${status.ok ? "text-green-300" : "text-red-400"}`}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
