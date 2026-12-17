"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Controller = {
  controllerId: string;
  name: string;
  serialNumber: string | null;
  connectionState: string | null;
  temperature: number | null;
  targetTemperature: number | null;
  temperatureUnit: string | null;
  lastActivityAt: string | null;
  lastReceivedAt: string | null;
};

function formatTemperature(value: number | null, unit: string | null, locale: string) {
  if (value === null || !Number.isFinite(value)) return null;
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
  const normalized = unit?.trim().toLowerCase();
  const suffix = normalized === "c" || normalized === "celsius"
    ? "°C"
    : normalized === "f" || normalized === "fahrenheit"
      ? "°F"
      : unit?.trim() ?? "";
  return suffix ? `${formatted} ${suffix}` : formatted;
}

function formatTimestamp(value: string | null, locale: string, missing: string) {
  if (!value) return missing;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? missing : date.toLocaleString(locale);
}

export default function RaptTemperaturePanel({ batchId }: { batchId: string }) {
  const { t, language } = useTranslation();
  const [controllers, setControllers] = useState<Controller[]>([]);
  const [error, setError] = useState(false);
  const locale = language === "nb" ? "nb-NO" : "en-GB";

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timer: number | undefined;
    setControllers([]);
    setError(false);
    const refresh = async () => {
      try {
        const response = await fetch(
          `/api/batches/${encodeURIComponent(batchId)}/rapt-temperature`,
          { signal: controller.signal }
        );
        if (!response.ok) throw new Error("Could not load RAPT temperature data");
        const body = await response.json();
        if (active && Array.isArray(body.controllers)) {
          setControllers(body.controllers);
          setError(false);
        } else if (active) {
          throw new Error("Invalid RAPT temperature response");
        }
      } catch {
        if (active && !controller.signal.aborted) setError(true);
      } finally {
        if (active) timer = window.setTimeout(() => void refresh(), 60_000);
      }
    };
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [batchId]);

  if (!error && controllers.length === 0) return null;

  return (
    <section className="mb-5 rounded-xl border border-white/10 bg-white/[0.04] p-5">
      <h3 className="mb-3 text-lg font-semibold text-green-300">
        {t("RAPT temperature")}
      </h3>
      {error ? (
        <p role="status" className="text-sm text-amber-200">
          {t("RAPT temperature data could not be loaded.")}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {controllers.map((controller) => {
            const state = controller.connectionState?.trim() ?? "";
            const normalized = state.toLowerCase();
            const offline = ["offline", "disconnected", "not connected", "notconnected"].includes(normalized);
            const online = ["online", "connected"].includes(normalized);
            return (
              <article
                key={controller.controllerId}
                className="rounded-lg border border-white/10 bg-black/20 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="font-semibold text-white">{controller.name}</h4>
                    {controller.serialNumber && (
                      <p className="text-xs text-white/50">{controller.serialNumber}</p>
                    )}
                  </div>
                  <span
                    className={`rounded-full border px-2 py-1 text-xs ${
                      offline
                        ? "border-amber-400/40 text-amber-200"
                        : online
                          ? "border-green-400/40 text-green-200"
                          : "border-white/20 text-white/60"
                    }`}
                  >
                    {offline
                      ? t("Reported offline")
                      : online
                        ? t("Reported online")
                        : state || t("Connection status unknown")}
                  </span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs text-white/50">{t("Current temperature")}</dt>
                    <dd className="mt-1 font-semibold text-white">
                      {formatTemperature(controller.temperature, controller.temperatureUnit, locale)
                        ?? t("Not reported")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-white/50">{t("Reported target")}</dt>
                    <dd className="mt-1 font-semibold text-white">
                      {formatTemperature(controller.targetTemperature, controller.temperatureUnit, locale)
                        ?? t("Not reported")}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-white/50">{t("Last activity reported by RAPT")}</dt>
                    <dd className="mt-1 text-sm text-white/85">
                      {formatTimestamp(controller.lastActivityAt, locale, t("Not reported"))}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-white/50">{t("Last synced by Connect")}</dt>
                    <dd className="mt-1 text-sm text-white/85">
                      {formatTimestamp(controller.lastReceivedAt, locale, t("Not reported"))}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      )}
      {!error && (
        <p className="mt-3 text-xs text-white/50">
          {t("Freshness cannot yet be classified because this controller's telemetry cadence has not been verified.")}
        </p>
      )}
    </section>
  );
}
