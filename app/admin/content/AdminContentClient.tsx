"use client";

import PageLoading from "@/app/components/PageLoading";
import { FormEvent, useCallback, useEffect, useState } from "react";
import DatePickerInput from "@/app/components/DatePickerInput";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import ExpandArrowButton from "@/app/components/ExpandArrowButton";
import AdminPage from "@/app/admin/AdminPage";
import * as ui from "@/app/admin/styles";

interface ChangelogEntry {
  version: string;
  entry_date: string;
  title: string;
  body: string;
}

interface Announcement {
  id: string;
  title: string;
  body: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
}

interface PendingRemoval {
  kind: "changelog" | "announcement";
  id: string;
}

async function responseJson(response: Response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Content request failed");
  return data;
}

export function AdminContentClient() {
  const [changelog, setChangelog] = useState<ChangelogEntry[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [version, setVersion] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementBody, setAnnouncementBody] = useState("");
  const [announcementActive, setAnnouncementActive] = useState(true);
  const [announcementStarts, setAnnouncementStarts] = useState("");
  const [announcementEnds, setAnnouncementEnds] = useState("");
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [savingMaintenance, setSavingMaintenance] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);
  const [showSavedChangelogs, setShowSavedChangelogs] = useState(false);
  const [showSavedAnnouncements, setShowSavedAnnouncements] = useState(false);

  const load = useCallback(async () => {
    const [data, statusData] = await Promise.all([
      responseJson(await fetch("/api/admin/content", { cache: "no-store", credentials: "include" })),
      responseJson(await fetch("/api/site-status", { cache: "no-store" })),
    ]);
    setChangelog(data.changelog);
    setAnnouncements(data.announcements);
    setMaintenanceMessage(statusData.maintenanceNotice ?? "");
    setMaintenanceEnabled(!!statusData.maintenanceNotice);
  }, []);

  useEffect(() => {
    load()
      .catch((loadError) => {
        console.error("Could not load admin content", loadError);
        setError("Could not load content management data.");
      })
      .finally(() => setLoading(false));
  }, [load]);

  async function saveChangelog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved("");
    try {
      await responseJson(await fetch("/api/admin/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ kind: "changelog", version, date, title, body }),
      }));
      setSaved("Release note saved.");
      await load();
    } catch (saveError) {
      console.error("Could not save changelog entry", saveError);
      setError(saveError instanceof Error ? saveError.message : "Could not save release note.");
    } finally {
      setSaving(false);
    }
  }

  async function saveAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSaved("");
    try {
      await responseJson(await fetch("/api/admin/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          kind: "announcement",
          title: announcementTitle,
          body: announcementBody,
          isActive: announcementActive,
          startsAt: announcementStarts ? new Date(announcementStarts).toISOString() : null,
          endsAt: announcementEnds ? new Date(announcementEnds).toISOString() : null,
        }),
      }));
      setAnnouncementTitle("");
      setAnnouncementBody("");
      setAnnouncementStarts("");
      setAnnouncementEnds("");
      setSaved("Announcement created.");
      await load();
    } catch (saveError) {
      console.error("Could not create announcement", saveError);
      setError(saveError instanceof Error ? saveError.message : "Could not create announcement.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(kind: "changelog" | "announcement", id: string) {
    setError("");
    try {
      await responseJson(await fetch(
        `/api/admin/content?kind=${kind}&id=${encodeURIComponent(id)}`,
        { method: "DELETE", credentials: "include" }
      ));
      await load();
      return true;
    } catch (deleteError) {
      console.error(`Could not delete ${kind}`, deleteError);
      setError(deleteError instanceof Error ? deleteError.message : `Could not delete ${kind}.`);
      return false;
    }
  }

  async function saveMaintenance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingMaintenance(true);
    setError("");
    setSaved("");
    try {
      await responseJson(await fetch("/api/site-status", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ enabled: maintenanceEnabled, message: maintenanceMessage }),
      }));
      window.dispatchEvent(new Event("site-status-updated"));
      setSaved(maintenanceEnabled ? "Service notice is live." : "Service notice is disabled.");
    } catch (saveError) {
      console.error("Could not save service notice", saveError);
      setError(saveError instanceof Error ? saveError.message : "Could not update service notice.");
    } finally {
      setSavingMaintenance(false);
    }
  }

  return (
    <AdminPage title="Site content" subtitle="Manage update notes and member announcements.">
        {error && <p role="alert" className={ui.alert}>{error}</p>}
        {saved && <p role="status" className={ui.notice}>{saved}</p>}

        <div className="grid items-stretch gap-8 lg:grid-cols-2">
          <section className="flex h-full min-w-0 flex-col">
            <h2 className={ui.heading}>Changelogs</h2>
            <form onSubmit={saveChangelog} className={`${ui.panel} flex flex-1 flex-col gap-4`}>
              <label className="block text-sm font-medium text-white/75">Version
                <input required maxLength={32} value={version} onChange={(event) => setVersion(event.target.value)} placeholder="0.3.0" className={`${ui.field} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-white/75">Release date
                <DatePickerInput required type="date" value={date} onValueChange={setDate} className={`${ui.field} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-white/75">Title
                <input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} className={`${ui.field} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-white/75">Markdown body
                <textarea required maxLength={10000} rows={6} value={body} onChange={(event) => setBody(event.target.value)} className={`${ui.field} mt-1`} />
              </label>
              <div className="mt-auto space-y-2 pt-3">
                <button disabled={saving} className={ui.primaryButton}>
                  {saving ? "Saving…" : "Save release note"}
                </button>
              </div>
            </form>
            <section className={`${ui.panel} mt-4 !py-3`}>
              <div className="flex w-full items-center justify-between gap-3 text-left">
                <span className="flex items-center gap-2 font-medium">
                  <span>Saved changelogs</span>
                  <span className="text-sm text-white/60">
                    {loading ? "Loading…" : `${changelog.length} ${changelog.length === 1 ? "entry" : "entries"}`}
                  </span>
                </span>
                <ExpandArrowButton
                  expanded={showSavedChangelogs}
                  label="saved changelogs"
                  controls="saved-changelogs-list"
                  onClick={() => setShowSavedChangelogs((open) => !open)}
                />
              </div>
              <div
                id="saved-changelogs-list"
                hidden={!showSavedChangelogs}
                className="mt-3 max-h-72 space-y-2 overflow-y-auto border-t border-white/10 pt-3"
              >
                {loading ? <PageLoading as="p" className="text-sm text-white/60">Loading…</PageLoading> : changelog.length === 0 ? (
                  <p className="text-sm text-white/60">No saved changelogs yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {changelog.map((entry) => (
                      <li key={entry.version} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/20 p-3">
                        <button type="button" onClick={() => {
                          setVersion(entry.version);
                          setDate(entry.entry_date);
                          setTitle(entry.title);
                          setBody(entry.body);
                        }} className="min-w-0 text-left hover:text-green-200">
                          <span className="block font-medium">{entry.version} · {entry.title}</span>
                          <span className="text-xs text-white/60">{entry.entry_date}</span>
                        </button>
                        <button type="button" onClick={() => setPendingRemoval({ kind: "changelog", id: entry.version })} className="min-h-11 px-2 text-sm text-red-300 underline underline-offset-4">Delete</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </section>

          <section className="flex h-full min-w-0 flex-col">
            <h2 className={ui.heading}>Announcements</h2>
            <form onSubmit={saveAnnouncement} className={`${ui.panel} flex flex-1 flex-col gap-4`}>
              <label className="block text-sm font-medium text-white/75">Title
                <input required maxLength={160} value={announcementTitle} onChange={(event) => setAnnouncementTitle(event.target.value)} className={`${ui.field} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-white/75">Message
                <textarea required maxLength={5000} rows={5} value={announcementBody} onChange={(event) => setAnnouncementBody(event.target.value)} className={`${ui.field} mt-1`} />
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="h-5 w-5 accent-green-600" checked={announcementActive} onChange={(event) => setAnnouncementActive(event.target.checked)} />
                Active immediately (optional schedule still applies)
              </label>
              <label className="block text-sm font-medium text-white/75">Starts (optional)
                <DatePickerInput type="datetime-local" value={announcementStarts} onValueChange={setAnnouncementStarts} className={`${ui.field} mt-1`} />
              </label>
              <label className="block text-sm font-medium text-white/75">Ends (optional)
                <DatePickerInput type="datetime-local" value={announcementEnds} onValueChange={setAnnouncementEnds} className={`${ui.field} mt-1`} />
              </label>
              <div className="mt-auto pt-3">
                <button disabled={saving} className={ui.primaryButton}>
                  {saving ? "Saving…" : "Create announcement"}
                </button>
              </div>
            </form>
            <section className={`${ui.panel} mt-4 !py-3`}>
              <div className="flex w-full items-center justify-between gap-3 text-left">
                <span className="flex items-center gap-2 font-medium">
                  <span>Saved announcements</span>
                  <span className="text-sm text-white/60">
                    {loading ? "Loading…" : `${announcements.length} ${announcements.length === 1 ? "entry" : "entries"}`}
                  </span>
                </span>
                <ExpandArrowButton
                  expanded={showSavedAnnouncements}
                  label="saved announcements"
                  controls="saved-announcements-list"
                  onClick={() => setShowSavedAnnouncements((open) => !open)}
                />
              </div>
              <div
                id="saved-announcements-list"
                hidden={!showSavedAnnouncements}
                className="mt-3 max-h-72 space-y-2 overflow-y-auto border-t border-white/10 pt-3"
              >
                {loading ? <PageLoading as="p" className="text-sm text-white/60">Loading…</PageLoading> : announcements.length === 0 ? (
                  <p className="text-sm text-white/60">No saved announcements yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {announcements.map((announcement) => (
                      <li key={announcement.id} className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-black/20 p-3">
                        <div className="min-w-0">
                          <p className="font-medium">{announcement.title}</p>
                          <p className="line-clamp-2 text-sm text-white/60">{announcement.body}</p>
                          <p className="mt-1 text-xs text-white/60">{announcement.is_active ? "Active" : "Inactive"}</p>
                        </div>
                        <button type="button" onClick={() => setPendingRemoval({ kind: "announcement", id: announcement.id })} className="min-h-11 shrink-0 px-2 text-sm text-red-300 underline underline-offset-4">Delete</button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </section>
        </div>
        <section className="mt-10">
          <h2 className="text-lg font-semibold text-green-300">Maintenance notice</h2>
          <p className="mt-1 text-sm text-white/60">
            This displays an announcement banner across the site; it does not disable access or put the app in read-only mode.
          </p>
          <form onSubmit={saveMaintenance} className={`${ui.panel} mt-3 space-y-4`}>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" className="h-5 w-5 accent-green-600" checked={maintenanceEnabled} onChange={(event) => setMaintenanceEnabled(event.target.checked)} />
              Show service notice
            </label>
            <label className="block text-sm font-medium text-white/75">Notice
              <textarea
                value={maintenanceMessage}
                onChange={(event) => setMaintenanceMessage(event.target.value)}
                maxLength={500}
                rows={2}
                placeholder="We will be performing maintenance…"
                className={`${ui.field} mt-1`}
              />
            </label>
            <button disabled={savingMaintenance} className={ui.amberButton}>
              {savingMaintenance ? "Saving…" : "Save service notice"}
            </button>
          </form>
        </section>
        <ConfirmDialog
          open={pendingRemoval !== null}
          title={`Delete ${pendingRemoval?.kind ?? "content"} entry?`}
          message="This action permanently removes this entry and cannot be undone."
          confirmLabel="Delete"
          onConfirm={() =>
            pendingRemoval
              ? remove(pendingRemoval.kind, pendingRemoval.id)
              : Promise.resolve(false)
          }
          onCancel={() => setPendingRemoval(null)}
        />
      </AdminPage>
  );
}
