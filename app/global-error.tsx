"use client";

import "./globals.css";
import { useEffect } from "react";
import BugReport from "@/app/components/BugReport";

const inEnglish = (text: string) => text;

// Replaces the whole site when its frame fails, so nothing from it (language, menu) can be used here.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error("Batchlogg could not be shown", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-black px-4 text-white antialiased">
        <title>Something went wrong | Batchlogg</title>
        <main className="w-full max-w-lg rounded-xl border border-white/10 bg-white/5 p-8 text-center">
          <h1 className="text-3xl font-bold text-green-300">Something went wrong.</h1>
          <p className="mb-8 mt-3 text-white/70">
            Batchlogg could not be shown. Your saved batches and recipes are not affected.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-5 py-2 font-semibold transition hover:bg-white/20"
          >
            Try again
          </button>
          <div><BugReport kind="site-crash" error={error} t={inEnglish} /></div>
        </main>
      </body>
    </html>
  );
}
