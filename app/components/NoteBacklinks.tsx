"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type ReferencingNote = {
  id: string;
  title: string;
  updated_at: string;
};

export default function NoteBacklinks({
  type,
  itemId,
}: {
  type: "recipe" | "batch";
  itemId: string;
}) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState<ReferencingNote[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const params = new URLSearchParams({ type, id: itemId });
        const response = await fetch(`/api/notes/backlinks?${params}`, {
          cache: "no-store",
          credentials: "include",
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || t("Could not load note backlinks."));
        if (active) setNotes(result.notes ?? []);
      } catch (loadError) {
        console.error("Could not load note backlinks", loadError);
        if (active) {
          setError(loadError instanceof Error ? loadError.message : t("Could not load note backlinks."));
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [type, itemId, t]);

  return (
    <section aria-labelledby={`note-backlinks-${itemId}`} className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <h2 id={`note-backlinks-${itemId}`} className="font-semibold text-green-100">
        {t("Referenced in notes")}
      </h2>
      {error ? (
        <p role="status" className="mt-2 text-sm text-amber-200">{error}</p>
      ) : notes.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {notes.map((note) => (
            <li key={note.id}>
              <Link
                href={`/notes?id=${encodeURIComponent(note.id)}`}
                className="inline-flex rounded-lg border border-green-300/20 bg-green-500/10 px-3 py-1.5 text-sm text-green-100 underline-offset-2 hover:underline"
              >
                {note.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-white/50">{t("No notes reference this item yet.")}</p>
      )}
    </section>
  );
}
