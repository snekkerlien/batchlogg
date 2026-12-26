"use client";

import PageLoading from "@/app/components/PageLoading";
import { useEffect, useState } from "react";
import { CHECKOUT_READY } from "@/lib/billing/purchases";
import type { FeatureToggle, FeatureToggleKey } from "@/lib/features/toggles";
import * as ui from "@/app/admin/styles";

const paymentsOnMessage = `Turn payments on?

Members without a paid or granted plan go back to the Free limits right away. Nothing they saved is deleted. Tell them well before you do this.${CHECKOUT_READY ? "" : "\n\nCheckout is not ready, so nobody can buy a plan yet."}`;
const paymentsOffMessage = `Turn payments off?

Every member can use everything in Pro, and nobody can buy a plan. Subscriptions that are already running are still charged until they are cancelled.`;

export default function FeatureRolloutClient() {
  const [toggles, setToggles] = useState<FeatureToggle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Record<string, boolean>>({});

  useEffect(() => {
    loadToggles();
  }, []);

  async function loadToggles() {
    try {
      const response = await fetch("/api/admin/feature-toggles");
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Failed to load feature toggles (${response.status})`);
      }
      const data = await response.json();
      setToggles(data);
      setError(null);
    } catch (err) {
      console.error("Error loading toggles:", err);
      setError(err instanceof Error ? err.message : "Failed to load feature toggles");
    } finally {
      setLoading(false);
    }
  }

  async function handleToggle(toggleKey: FeatureToggleKey, newValue: boolean) {
    if (toggleKey === "payments" && !window.confirm(newValue ? paymentsOnMessage : paymentsOffMessage)) return;
    setSaving((prev) => ({ ...prev, [toggleKey]: true }));

    try {
      const response = await fetch("/api/admin/feature-toggles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: toggleKey, enabled: newValue }),
      });

      if (!response.ok) {
        throw new Error(`Failed to update feature toggle (${response.status}). Check the server logs.`);
      }

      const { toggle: updatedToggle, auditError }: { toggle: FeatureToggle; auditError: boolean } = await response.json();
      setToggles((prev) =>
        prev.map((t) => (t.key === toggleKey ? updatedToggle : t))
      );
      window.dispatchEvent(new Event("batchlogg-preferences-saved"));
      setError(auditError ? "The feature was updated, but the audit log could not be saved. Check the server logs." : null);
    } catch (err) {
      console.error("Error updating toggle:", err);
      setError(err instanceof Error ? err.message : "Failed to update feature toggle");
    } finally {
      setSaving((prev) => ({ ...prev, [toggleKey]: false }));
    }
  }

  if (loading) {
    return (
      <PageLoading as="div" className="text-center py-8">
        <div className="inline-block rounded-lg border border-white/10 bg-white/5 px-6 py-3">
          <p className="text-white/60">Loading feature toggles...</p>
        </div>
      </PageLoading>
    );
  }

  return (
    <>
      {error && <p role="alert" className={ui.alert}>{error}</p>}

      {toggles.length === 0 ? (
        <p className={ui.empty}>No feature toggles available.</p>
      ) : (
        <ul className={ui.list}>
          {toggles.map((toggle) => (
            <li key={toggle.key} className="flex items-center justify-between gap-4 p-4 sm:px-5">
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{toggle.name}</h2>
                {toggle.description && (
                  <p className="mt-0.5 text-sm text-white/65">{toggle.description}</p>
                )}
                {toggle.requires_developer_only && (
                  <span className={`${ui.badge} ${ui.tones.blue} mt-2`}>Developer only</span>
                )}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={toggle.enabled}
                aria-label={toggle.name}
                onClick={() => handleToggle(toggle.key, !toggle.enabled)}
                disabled={saving[toggle.key] || false}
                className="flex min-h-11 shrink-0 items-center gap-3 rounded-lg text-sm font-semibold disabled:cursor-wait disabled:opacity-50"
              >
                <span className={toggle.enabled ? "text-green-200" : "text-white/60"}>
                  {saving[toggle.key] ? "Saving…" : toggle.enabled ? "On" : "Off"}
                </span>
                <span aria-hidden="true" className={`flex h-7 w-12 items-center rounded-full border px-0.5 transition ${toggle.enabled ? "border-green-400/60 bg-green-700" : "border-white/20 bg-black/40"}`}>
                  <span className={`h-5 w-5 rounded-full bg-white transition ${toggle.enabled ? "translate-x-[1.35rem]" : "opacity-60"}`} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <section className="mt-8">
        <h2 className={ui.heading}>How it works</h2>
        <ul className="list-inside list-disc space-y-1 text-sm text-white/65">
          <li>Developers can access disabled features for testing.</li>
          <li>Enable a feature when you are ready to release it.</li>
          <li>Payments is different: while it is off, every member can use everything in Pro.</li>
          <li>Changes are recorded in the audit log.</li>
        </ul>
      </section>
    </>
  );
}
