"use client";

import { useCallback, useEffect, useState } from "react";
import { DeviceOverview } from "@/app/components/BrewingDevices";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import { useTranslation } from "@/lib/i18n/useTranslation";

type ConnectComputer = {
  id: string;
  computer_name: string;
  created_at: string;
  last_used_at: string;
};

export default function ConnectSettings() {
  const { t, language } = useTranslation();
  const [state, setState] = useState<{
    hasPro: boolean;
    computers: ConnectComputer[];
  } | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [pendingSignOut, setPendingSignOut] = useState<ConnectComputer | null>(null);
  const locale = language === "nb" ? "nb-NO" : "en-GB";

  const load = useCallback(async () => {
    const response = await fetch("/api/connect/computers", {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Could not load Batchlogg Connect");
    setState(await response.json());
    setError("");
  }, []);

  useEffect(() => {
    load().catch((loadError) => {
      console.error("Could not load Batchlogg Connect settings", loadError);
      setError(t("Batchlogg Connect could not be loaded."));
    });
  }, [load, t]);

  async function signOutComputer(computer: ConnectComputer) {
    setStatus("");
    setError("");
    try {
      const response = await fetch("/api/connect/computers", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: computer.id }),
      });
      if (!response.ok && response.status !== 404) {
        throw new Error("Could not sign out this computer");
      }
      setStatus(t("{name} was signed out of Batchlogg Connect.").replace("{name}", computer.computer_name));
      await load();
      return true;
    } catch (signOutError) {
      console.error("Could not sign out Connect computer", signOutError);
      setError(t("This computer could not be signed out. Please try again."));
      return false;
    }
  }

  return (
    <section id="batchlogg-connect" aria-labelledby="batchlogg-connect-title" className="mb-8 scroll-mt-6 border-b border-white/10 pb-6">
      <h2 id="batchlogg-connect-title" className="mb-1 text-center text-lg font-semibold text-green-300">
        Batchlogg Connect
      </h2>
      <p className="mb-4 text-center text-sm text-zinc-400">
        {t("Batchlogg Connect sends readings from the devices near your PC. Choose which batch each device logs to here or on the batch page.")}
      </p>

      {error && <p role="alert" className="mb-3 text-center text-sm text-red-300">{error}</p>}
      <p role="status" className="mb-3 text-center text-sm text-green-200">{status}</p>

      {state?.hasPro && (
        <div className="mx-auto grid max-w-2xl gap-5 sm:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-white/85">{t("Signed in computers")}</h3>
            {state.computers.length === 0 ? (
              <p className="text-sm text-white/60">{t("No computers are signed in yet.")}</p>
            ) : (
              <ul className="space-y-2">
                {state.computers.map((computer) => (
                  <li key={computer.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/20 p-3 text-sm">
                    <span>
                      <span className="block font-medium text-white">{computer.computer_name}</span>
                      <span className="block text-xs text-white/55">
                        {t("Last used")}{" "}
                        <time dateTime={computer.last_used_at}>
                          {new Date(computer.last_used_at).toLocaleString(locale)}
                        </time>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPendingSignOut(computer)}
                      aria-label={`${t("Sign out")}: ${computer.computer_name}`}
                      className="min-h-11 rounded-lg border border-red-300/30 px-3 text-xs font-semibold text-red-200 hover:bg-red-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300"
                    >
                      {t("Sign out")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-white/85">{t("Devices")}</h3>
            <DeviceOverview />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingSignOut !== null}
        title={t("Sign out of Batchlogg Connect?")}
        message={t("{name} will stop uploading readings until someone signs in again.").replace("{name}", pendingSignOut?.computer_name ?? "")}
        confirmLabel={t("Sign out")}
        pendingLabel={t("Signing out…")}
        onConfirm={() => (pendingSignOut ? signOutComputer(pendingSignOut) : false)}
        onCancel={() => setPendingSignOut(null)}
      />
    </section>
  );
}
