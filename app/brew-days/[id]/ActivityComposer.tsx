"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type TextType = "note" | "tasting_note" | "measurement";
type Tab = TextType | "photo";

const QUICK_ACTIONS = [
  "🍻 Cheers!",
  "👃 Smells amazing",
  "🔥 Looking good",
  "🙋 Need a hand",
  "☕ Taking a break",
  "🎉 Nailed it",
] as const;

export default function ActivityComposer({
  saving,
  onPostText,
  onUploadPhoto,
}: {
  saving: boolean;
  onPostText: (type: TextType, content: string) => Promise<boolean>;
  onUploadPhoto: (formData: FormData) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("note");
  const [content, setContent] = useState("");
  const [fileName, setFileName] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const tabs: { id: Tab; icon: string; label: string }[] = [
    { id: "note", icon: "📝", label: t("Note") },
    { id: "tasting_note", icon: "👅", label: t("Tasting") },
    { id: "measurement", icon: "📏", label: t("Measurement") },
    { id: "photo", icon: "📸", label: t("Photo") },
  ];

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (saving) return;
    if (tab === "photo") {
      const form = formEvent.currentTarget;
      const formData = new FormData(form);
      if (!formData.get("file")) return;
      if (await onUploadPhoto(formData)) {
        form.reset();
        setFileName("");
      }
      return;
    }
    const trimmed = content.trim();
    if (!trimmed) return;
    if (await onPostText(tab, trimmed)) setContent("");
  }

  function submitOnShortcut(keyEvent: KeyboardEvent<HTMLTextAreaElement>) {
    if (keyEvent.key === "Enter" && (keyEvent.ctrlKey || keyEvent.metaKey)) {
      keyEvent.preventDefault();
      formRef.current?.requestSubmit();
    }
  }

  return (
    <section aria-labelledby="composer-heading" className="rounded-xl border border-white/10 bg-black/60 p-4 backdrop-blur-md sm:p-5">
      <h2 id="composer-heading" className="mb-3 text-sm font-semibold uppercase tracking-widest text-green-300">
        {t("Cheer the crew")}
      </h2>
      <div className="mb-4 flex flex-wrap gap-2">
        {QUICK_ACTIONS.map((action) => (
          <button
            key={action}
            type="button"
            disabled={saving}
            onClick={() => void onPostText("note", t(action))}
            className="min-h-10 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-sm transition-transform hover:-translate-y-0.5 hover:bg-white/15 active:scale-95 disabled:opacity-60"
          >
            {t(action)}
          </button>
        ))}
      </div>

      <div role="tablist" aria-label={t("Update type")} className="mb-3 grid grid-cols-4 gap-1 rounded-lg bg-white/5 p-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`composer-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="composer-panel"
            onClick={() => setTab(item.id)}
            className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1.5 text-[11px] font-medium sm:flex-row sm:gap-1 sm:px-2 sm:text-sm ${
              tab === item.id ? "bg-green-700 text-white shadow" : "text-white/65 hover:bg-white/10"
            }`}
          >
            <span aria-hidden="true">{item.icon}</span>
            <span className="max-w-full truncate">{item.label}</span>
          </button>
        ))}
      </div>

      <form
        ref={formRef}
        id="composer-panel"
        role="tabpanel"
        aria-labelledby={`composer-tab-${tab}`}
        onSubmit={submit}
        className="space-y-3"
      >
        {tab === "photo" ? (
          <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-white/20 bg-black/30 p-4 text-center text-sm text-white/70 hover:border-green-400/50 focus-within:border-green-400">
            <span aria-hidden="true" className="text-2xl">📸</span>
            <span>{fileName || t("Choose a photo to share")}</span>
            <span className="text-xs text-white/45">{t("JPEG, PNG, or WebP, up to 5 MB.")}</span>
            <input
              name="file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(inputEvent) => setFileName(inputEvent.target.files?.[0]?.name ?? "")}
              className="sr-only"
            />
          </label>
        ) : (
          <label className="block text-sm">
            <span className="sr-only">{t("Write an update")}</span>
            <textarea
              value={content}
              onChange={(inputEvent) => setContent(inputEvent.target.value)}
              onKeyDown={submitOnShortcut}
              required
              maxLength={2000}
              rows={3}
              placeholder={tab === "measurement"
                ? t("For example, 1.048 SG at 20°C")
                : tab === "tasting_note"
                  ? t("How does it taste or smell?")
                  : t("Write an update…")}
              className="w-full rounded-lg border border-white/20 bg-black/40 p-3"
            />
          </label>
        )}
        <div className="flex items-center justify-between gap-2">
          <p className="hidden text-xs text-white/40 sm:block">{tab === "photo" ? "" : t("Ctrl + Enter to post")}</p>
          <button
            type="submit"
            disabled={saving || (tab !== "photo" && !content.trim()) || (tab === "photo" && !fileName)}
            className="min-h-10 rounded-lg bg-green-700 px-5 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-60"
          >
            {saving ? t("Saving…") : tab === "photo" ? t("Share photo") : t("Post update")}
          </button>
        </div>
      </form>
    </section>
  );
}
