"use client";

import PageLoading from "@/app/components/PageLoading";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import { useTranslation } from "@/lib/i18n/useTranslation";

interface ChangelogEntry {
  version: string;
  entry_date: string;
  title: string;
  body: string;
}

export default function ChangelogClient() {
  const { t, language } = useTranslation();
  const [logs, setLogs] = useState<ChangelogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    function updateScrollPosition() {
      setShowBackToTop(window.scrollY > 400);
    }

    updateScrollPosition();
    window.addEventListener("scroll", updateScrollPosition, { passive: true });
    return () => window.removeEventListener("scroll", updateScrollPosition);
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const response = await fetch("/api/changelog-history", {
          cache: "no-store",
          credentials: "include",
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || t("Could not load changelogs"));

        setLogs(data.logs);
      } catch (err) {
        console.error("Could not load changelog", err);
        setError(t("Could not load changelogs."));
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [t]);

  if (loading) {
    return (
      <PageLoading as="main" className="flex min-h-screen items-center justify-center text-white">
        {t("Loading changelogs…")}
      </PageLoading>
    );
  }

  return (
    <main className="min-h-screen px-6 py-12 text-white">
      <div className="relative mx-auto w-full max-w-4xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-8 sm:pt-16">

        <div className="absolute right-4 top-4 z-40">
          <MenuOverlay current="changelog" />
        </div>

        <div className="absolute top-2 sm:top-4 left-4 z-40">
          <BackButton />
        </div>

        <PageHeading
          title={t("Changelogs")}
          subtitle={t("See what’s new and what has changed over time.")}
        />

        {error && (
          <p role="alert" className="mb-4 text-sm text-amber-300">
            {error}
          </p>
        )}

        <section className="overflow-hidden rounded-xl border border-white/10 bg-white/5">
          <ol className="space-y-4 p-6">
            {logs.length ? (
              logs.map((log) => (
                <li
                  key={log.version}
                  className="rounded-xl bg-black/40 p-4 border border-white/10"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold">{log.title}</h2>
                    <span className="text-white/50">
                      {new Date(log.entry_date).toLocaleDateString(
                        language === "nb" ? "nb-NO" : "en-GB"
                      )}
                    </span>
                  </div>

                  <p className="text-sm text-white/60 mt-1">
                    {t("Version")} {log.version}
                  </p>

                  <div className="mt-4 break-words text-sm leading-6 text-white/85 [&_h1]:mb-3 [&_h1]:mt-5 [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:text-base [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ol_li]:list-decimal [&_p]:my-2 [&_ul]:my-2 [&_ul]:space-y-1 [&_ol]:my-2 [&_ol]:space-y-1">
                    <ReactMarkdown>{log.body}</ReactMarkdown>
                  </div>
                </li>
              ))
            ) : (
              <li className="m-auto text-sm text-white/55">
                {t("No changelogs yet.")}
              </li>
            )}
          </ol>
        </section>
      </div>
      {showBackToTop && (
        <button
          type="button"
          onClick={() =>
            window.scrollTo({
              top: 0,
              behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "auto"
                : "smooth",
            })
          }
          className="fixed bottom-5 right-5 z-50 hidden min-h-11 items-center gap-2 rounded-full border border-white/20 bg-zinc-900/95 md:inline-flex px-4 py-2 text-sm font-semibold text-white shadow-lg hover:border-green-300/40 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-300"
        >
          <span aria-hidden="true">↑</span>
          {t("Back to top")}
        </button>
      )}
    </main>
  );
}
