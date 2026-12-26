"use client";

import { useState } from "react";

export default function CopyReport({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy report");
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setLabel("Copied");
        } catch (error) {
          console.error("Could not copy the bug report", error);
          setLabel("Could not copy");
        }
        window.setTimeout(() => setLabel("Copy report"), 2000);
      }}
      className="min-h-11 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold transition hover:bg-white/20"
    >
      <span role="status">{label}</span>
    </button>
  );
}
