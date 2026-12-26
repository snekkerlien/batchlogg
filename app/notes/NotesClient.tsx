"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BackButton from "@/app/components/BackButton";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import MenuOverlay from "@/app/components/MenuOverlay";
import SiteName from "@/app/components/SiteName";
import PublicMentionText from "@/app/components/PublicMentionText";
import PublicMentionTextarea from "@/app/components/PublicMentionTextarea";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Note = {
  id: string;
  title: string;
  content: string;
  is_favorite: boolean;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
};

type NoteImage = {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
};

type ApiResult = {
  error?: string;
  warning?: string;
  note?: Note;
  notes?: Note[];
  image?: NoteImage;
  images?: NoteImage[];
};

async function readResult(response: Response): Promise<ApiResult> {
  try {
    return await response.json() as ApiResult;
  } catch (error) {
    console.error("Could not read the notes API response", error);
    throw new Error("Could not read the server response. Please try again.");
  }
}

export default function NotesClient({ initialNoteId }: { initialNoteId: string | null }) {
  const { t, language } = useTranslation();
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // undefined allows automatic selection; null keeps an explicit new draft open.
  const selection = useRef<string | null | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [images, setImages] = useState<NoteImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId]
  );

  const showNote = useCallback((note: Note | null | undefined) => {
    selection.current = note === null ? null : note?.id;
    setSelectedId(note?.id ?? null);
    setTitle(note?.title ?? "");
    setContent(note?.content ?? "");
  }, []);

  const loadNotes = useCallback(async (query: string, signal?: AbortSignal) => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      const response = await fetch(`/api/notes?${params}`, {
        cache: "no-store",
        credentials: "include",
        signal,
      });
      const result = await readResult(response);
      if (signal?.aborted) return;
      if (!response.ok) throw new Error(result.error || t("Could not load notes."));
      const loadedNotes = result.notes ?? [];
      setNotes(loadedNotes);
      const currentId = selection.current;
      if (currentId !== null && !loadedNotes.some((note) => note.id === currentId)) {
        const next = loadedNotes.find((note) => note.id === initialNoteId) ?? loadedNotes[0];
        if (next?.id !== currentId) showNote(next);
      }
      setError("");
    } catch (loadError) {
      if (signal?.aborted) return;
      console.error("Could not load personal notes", loadError);
      setError(loadError instanceof Error ? loadError.message : t("Could not load notes."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [initialNoteId, showNote, t]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadNotes(search, controller.signal);
    }, search ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadNotes, search]);

  useEffect(() => {
    if (!selectedId) {
      setImages([]);
      return;
    }
    let active = true;
    async function loadImages() {
      try {
        const response = await fetch(`/api/notes/${encodeURIComponent(selectedId!)}/images`, {
          cache: "no-store",
          credentials: "include",
        });
        const result = await readResult(response);
        if (!response.ok) throw new Error(result.error || t("Could not load note images."));
        if (active) setImages(result.images ?? []);
      } catch (imageError) {
        console.error("Could not load note images", imageError);
        if (active) setError(imageError instanceof Error ? imageError.message : t("Could not load note images."));
      }
    }
    void loadImages();
    return () => { active = false; };
  }, [selectedId, t]);

  function startNewNote() {
    showNote(null);
    setImages([]);
    setError("");
    setNotice("");
  }

  function selectNote(note: Note) {
    showNote(note);
    setError("");
    setNotice("");
  }

  async function saveNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        selectedId ? `/api/notes/${encodeURIComponent(selectedId)}` : "/api/notes",
        {
          method: selectedId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ title, content }),
        }
      );
      const result = await readResult(response);
      if (!response.ok || !result.note) {
        throw new Error(result.error || t("Could not save note."));
      }
      showNote(result.note);
      setNotice(t("Note saved."));
      await loadNotes(search);
    } catch (saveError) {
      console.error("Could not save personal note", saveError);
      setError(saveError instanceof Error ? saveError.message : t("Could not save note."));
    } finally {
      setBusy(false);
    }
  }

  async function toggleFlag(field: "isFavorite" | "isPinned") {
    if (!selectedNote) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/notes/${encodeURIComponent(selectedNote.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          [field]: field === "isFavorite" ? !selectedNote.is_favorite : !selectedNote.is_pinned,
        }),
      });
      const result = await readResult(response);
      if (!response.ok || !result.note) throw new Error(result.error || t("Could not update note."));
      await loadNotes(search);
    } catch (flagError) {
      console.error("Could not update note flags", flagError);
      setError(flagError instanceof Error ? flagError.message : t("Could not update note."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteNote() {
    if (!selectedId) return false;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/notes/${encodeURIComponent(selectedId)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const result = await readResult(response);
      if (!response.ok) throw new Error(result.error || t("Could not delete note."));
      setNotice(result.warning || t("Note deleted."));
      showNote(undefined);
      setImages([]);
      await loadNotes(search);
      return true;
    } catch (deleteError) {
      console.error("Could not delete personal note", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : t("Could not delete note."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function uploadImage(file: File | undefined) {
    if (!file || !selectedId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch(`/api/notes/${encodeURIComponent(selectedId)}/images`, {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const result = await readResult(response);
      if (!response.ok || !result.image) throw new Error(result.error || t("Could not upload image."));
      setImages((current) => [...current, result.image!]);
      setNotice(t("Image uploaded."));
    } catch (uploadError) {
      console.error("Could not upload note image", uploadError);
      setError(uploadError instanceof Error ? uploadError.message : t("Could not upload image."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteImage(image: NoteImage) {
    if (!selectedId) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/notes/${encodeURIComponent(selectedId)}/images?imageId=${encodeURIComponent(image.id)}`,
        { method: "DELETE", credentials: "include" }
      );
      const result = await readResult(response);
      if (!response.ok) throw new Error(result.error || t("Could not delete image."));
      setImages((current) => current.filter((item) => item.id !== image.id));
      if (result.warning) setNotice(result.warning);
    } catch (imageError) {
      console.error("Could not delete note image", imageError);
      setError(imageError instanceof Error ? imageError.message : t("Could not delete image."));
    } finally {
      setBusy(false);
    }
  }

  const dateFormatter = new Intl.DateTimeFormat(language === "nb" ? "nb-NO" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <section className="rounded-2xl border border-white/10 bg-black/55 shadow-2xl backdrop-blur-md">
      <header className="space-y-4 border-b border-white/10 p-5 sm:p-6">
        <div className="relative z-20 flex flex-wrap items-center justify-between gap-2">
          <BackButton />
          <MenuOverlay current="notes" />
        </div>
        <div className="text-center">
          <SiteName className="mb-2" />
          <h1 className="text-3xl font-bold text-green-300">{t("Personal notes")}</h1>
          <p className="mt-1 text-sm text-white/60">
            {t("A private place for brewing notes, ideas, lists, and reminders.")}
          </p>
        </div>
        <div className="flex justify-center">
          <button
            type="button"
            onClick={startNewNote}
            disabled={busy}
            className="rounded-lg border border-green-300/30 bg-green-500/15 px-4 py-2 font-semibold text-green-100 hover:bg-green-500/25"
          >
            {t("New note")}
          </button>
        </div>
      </header>

      {error && <p role="alert" className="mx-5 mt-4 rounded-lg bg-red-950/60 p-3 text-sm text-red-100 sm:mx-6">{error}</p>}
      {notice && <p role="status" className="mx-5 mt-4 rounded-lg bg-green-950/50 p-3 text-sm text-green-100 sm:mx-6">{notice}</p>}

      <div className="grid min-h-[34rem] grid-cols-[minmax(0,1fr)] lg:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="min-w-0 border-b border-white/10 p-4 lg:border-b-0 lg:border-r">
          <label className="sr-only" htmlFor="notes-search">{t("Search notes")}</label>
          <input
            id="notes-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            disabled={busy}
            placeholder={t("Search notes")}
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/40"
          />
          {loading ? (
            <p role="status" className="py-5 text-sm text-white/55">{t("Loading notes…")}</p>
          ) : notes.length ? (
            <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto lg:max-h-[34rem]">
              {notes.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    onClick={() => selectNote(note)}
                    disabled={busy}
                    aria-current={note.id === selectedId ? "true" : undefined}
                    className={`w-full rounded-lg px-3 py-3 text-left transition ${
                      note.id === selectedId
                        ? "bg-green-400/15 text-white ring-1 ring-green-300/25"
                        : "text-white/75 hover:bg-white/[0.06]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {note.is_pinned && <span aria-label={t("Pinned")}>📌</span>}
                      {note.is_favorite && <span aria-label={t("Favorite")}>★</span>}
                      <span className="truncate font-semibold">{note.title}</span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-white/45">
                      {note.content.slice(0, 500).replace(/\[@([^\]]+)\]\(batchlogg:\/\/[^)]+\)/g, "@$1") || t("No note text")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-5 text-sm text-white/55">{t("No notes found.")}</p>
          )}
        </aside>

        <div className="min-w-0 p-4 sm:p-6">
          {selectedNote && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-white/45">
                {t("Created")} {dateFormatter.format(new Date(selectedNote.created_at))}
                {" · "}{t("Updated")} {dateFormatter.format(new Date(selectedNote.updated_at))}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggleFlag("isFavorite")}
                  className="rounded-md border border-white/15 px-3 py-1.5 text-sm text-white/75 hover:bg-white/10 disabled:opacity-50"
                >
                  {selectedNote.is_favorite ? t("Unfavorite") : t("Favorite")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggleFlag("isPinned")}
                  className="rounded-md border border-white/15 px-3 py-1.5 text-sm text-white/75 hover:bg-white/10 disabled:opacity-50"
                >
                  {selectedNote.is_pinned ? t("Unpin") : t("Pin")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  className="rounded-md border border-red-300/20 px-3 py-1.5 text-sm text-red-200 hover:bg-red-950/40 disabled:opacity-50"
                >
                  {t("Delete")}
                </button>
              </div>
            </div>
          )}

          <form onSubmit={saveNote} className="space-y-4">
            <label className="block">
              <span className="sr-only">{t("Note title")}</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                disabled={busy}
                maxLength={160}
                required
                placeholder={t("Note title")}
                className="w-full rounded-lg border border-white/15 bg-black/30 px-4 py-3 text-xl font-semibold text-white placeholder:text-white/35"
              />
            </label>
            <PublicMentionTextarea
              value={content}
              onChange={setContent}
              disabled={busy}
              referenceScope="owned"
              showReadableMentions
              rows={12}
              maxLength={100_000}
              aria-label={t("Note content")}
              placeholder={t("Write anything you want to remember…")}
              className="min-h-64 w-full resize-y rounded-lg border border-white/15 bg-black/30 px-4 py-3 text-sm leading-6 text-white placeholder:text-white/35"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !title.trim()}
                className="rounded-lg border border-green-300/25 bg-green-600/70 px-5 py-2 font-semibold text-white hover:bg-green-600 disabled:opacity-50"
              >
                {busy ? t("Saving…") : t("Save note")}
              </button>
            </div>
          </form>

          {selectedNote && (
            <section aria-labelledby="note-images-heading" className="mt-8 border-t border-white/10 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="note-images-heading" className="font-semibold">{t("Images")}</h2>
                  <p className="mt-1 text-xs text-white/50">{t("JPEG, PNG, or WebP up to 5 MB each.")}</p>
                </div>
                <label className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm font-medium hover:bg-white/10">
                  {t("Upload image")}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={busy}
                    onChange={(event) => {
                      void uploadImage(event.target.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
              </div>
              {images.length > 0 && (
                <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {images.map((image) => (
                    <li key={image.id} className="relative overflow-hidden rounded-lg border border-white/10 bg-black/30">
                      <Link href={image.url} target="_blank" rel="noreferrer" className="block">
                        <Image
                          src={image.url}
                          alt={image.fileName}
                          width={640}
                          height={480}
                          unoptimized
                          className="h-36 w-full object-cover"
                        />
                      </Link>
                      <div className="flex items-center justify-between gap-2 p-2">
                        <span className="truncate text-xs text-white/70">{image.fileName}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void deleteImage(image)}
                          aria-label={`${t("Delete")} ${image.fileName}`}
                          className="shrink-0 text-xs text-red-200 underline disabled:opacity-50"
                        >
                          {t("Delete")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {selectedNote && (
            <section aria-labelledby="note-preview-heading" className="mt-8 border-t border-white/10 pt-5">
              <h2 id="note-preview-heading" className="mb-3 font-semibold">{t("Reference preview")}</h2>
              <div tabIndex={0} role="region" aria-labelledby="note-preview-heading" className="max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-black/25 p-4 text-sm leading-6 text-white/80">
                <PublicMentionText text={content} referenceScope="owned" />
              </div>
            </section>
          )}

          {!selectedNote && !loading && (
            <div className="mt-8 rounded-xl border border-dashed border-white/15 p-8 text-center">
              <p className="text-white/60">{t("Create your first note or choose one from the list.")}</p>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title={t("Delete this note?")}
        message={t("This also deletes its uploaded images and cannot be undone.")}
        confirmLabel={t("Delete note")}
        onConfirm={deleteNote}
        onCancel={() => setConfirmDelete(false)}
      />
    </section>
  );
}
