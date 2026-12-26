"use client";

import { useState } from "react";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import * as ui from "@/app/admin/styles";

interface AuditEvent {
  id: string | number;
  actor_name: string;
  action: string;
  action_label: string;
  target_type: string;
  target_id: string | null;
  details: string | null;
  created_at: string;
}

export default function AuditLogClient({
  events: initialEvents,
}: {
  events: AuditEvent[];
}) {
  const [events, setEvents] = useState(initialEvents);
  const [eventToDelete, setEventToDelete] = useState<AuditEvent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function deleteEvent() {
    if (!eventToDelete || deleting) return false;
    setDeleting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/audit-log", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: eventToDelete.id }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not delete audit log entry.");
      }
      setEvents((current) => current.filter((event) => event.id !== eventToDelete.id));
      if (data.warning) setNotice(data.warning);
      return true;
    } catch (deleteError) {
      console.error("Could not delete audit log entry", deleteError);
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete audit log entry."
      );
      return false;
    } finally {
      setDeleting(false);
    }
  }

  const days = new Map<string, AuditEvent[]>();
  for (const event of events) {
    const day = new Date(event.created_at).toLocaleDateString("en-GB", { dateStyle: "full", timeZone: "Europe/Oslo" });
    days.set(day, [...(days.get(day) ?? []), event]);
  }

  return (
    <>
      {error && <p role="alert" className={ui.alert}>{error}</p>}
      {notice && <p role="status" className="mb-5 text-sm text-amber-200">{notice}</p>}
      {!events.length ? (
        <p className={ui.empty}>No administrative actions have been recorded yet.</p>
      ) : (
        <div className="space-y-8">
          {[...days].map(([day, dayEvents]) => (
            <section key={day}>
              <h2 className={ui.heading}>{day}</h2>
              <ol className={ui.list}>
                {dayEvents.map((event) => (
                  <li key={event.id} className="flex items-start gap-3 px-4 py-3 sm:gap-5 sm:px-5">
                    <time dateTime={event.created_at} className="pt-0.5 text-sm tabular-nums text-white/55">
                      {new Date(event.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Oslo" })}
                    </time>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold">{event.action_label}</h3>
                      <p className="break-words text-sm text-white/70">
                        {event.actor_name} · {event.target_type}
                        {event.target_id ? <span className="break-all text-white/50">{` · ${event.target_id}`}</span> : ""}
                      </p>
                      {event.details && (
                        <p className="mt-1 break-words text-sm text-white/55">{event.details}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={deleting}
                      aria-label={`Delete ${event.action_label}`}
                      title="Delete entry"
                      onClick={() => {
                        setError("");
                        setEventToDelete(event);
                      }}
                      className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl text-white/40 transition hover:bg-red-500/10 hover:text-red-200 disabled:cursor-wait disabled:opacity-50"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={eventToDelete !== null}
        title="Delete audit log entry?"
        message="This permanently removes the selected entry from the audit log."
        confirmLabel="Delete entry"
        onConfirm={deleteEvent}
        onCancel={() => setEventToDelete(null)}
      />
    </>
  );
}
