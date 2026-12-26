"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { UnitAwareText } from "@/app/components/Units";
import type { ActiveBatch } from "@/lib/connect/batches";
import type { BrewingDevice } from "@/lib/connect/devices";
import { translateBatchError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

const REFRESH_MS = 60_000;
// The brewer is often sharing a camera on the PC while the list is open.
const CAMERA_REFRESH_MS = 5_000;
const KIND_LABELS: Record<string, string> = {
  tilt: "Tilt",
  ispindel: "iSpindel",
  gravitymon: "GravityMon",
  brewfather: "Brewfather",
  brewpiless: "BrewPiLess",
  brewblox: "Brewblox",
  inkbird: "Inkbird ITC-308",
  rapt_pill: "RAPT Pill",
};

const CONTROLLER_KINDS = ["rapt_controller", "brewpiless", "brewblox", "inkbird"];

function kindLabel(kind: string, t: (key: string) => string) {
  if (kind === "camera") return t("Camera");
  return KIND_LABELS[kind] ?? t(kind === "rapt_controller" ? "RAPT temperature controller" : "Hydrometer");
}

function categoryLabel(kind: string, t: (key: string) => string) {
  return CONTROLLER_KINDS.includes(kind) ? t("Temperature controllers") : t("Hydrometers");
}

const cardClass = "rounded-lg border border-white/10 bg-black/20 p-4";
const rowClass = "flex flex-col items-center gap-3";
const buttonClass =
  "min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-60";
const textButtonClass =
  "min-h-11 px-2 text-sm text-white/60 underline underline-offset-4 hover:text-white disabled:opacity-60";

type DeviceData = { devices: BrewingDevice[]; batches: ActiveBatch[]; others: BrewingDevice[] };
type DeviceChange = { batchId: string | null } | { hidden: boolean };

function useBrewingDevices(batchId?: string, refreshMs = REFRESH_MS) {
  const { t } = useTranslation();
  const [data, setData] = useState<DeviceData | null>(null);
  const [failed, setFailed] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const query = batchId ? `?batchId=${encodeURIComponent(batchId)}` : "";
      const response = await fetch(`/api/devices${query}`, {
        cache: "no-store",
        credentials: "include",
        signal,
      });
      if (!response.ok) throw new Error("Could not load devices");
      const next: DeviceData = await response.json();
      if (signal?.aborted) return;
      setData(next);
      setFailed(false);
    },
    [batchId]
  );

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    const refresh = () =>
      load(controller.signal).catch((loadError) => {
        if (controller.signal.aborted) return;
        console.error("Could not load devices", loadError);
        setFailed(true);
      });
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, refreshMs);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load, refreshMs]);

  async function save(device: BrewingDevice, change: DeviceChange) {
    setSavingId(device.id);
    setError("");
    try {
      const response = await fetch("/api/devices", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: device.source, id: device.id, ...change }),
      });
      if (!response.ok) {
        const result: { error?: string } = await response.json().catch(() => ({}));
        throw new Error(result.error || "Could not save the device");
      }
      await load();
      return true;
    } catch (saveError) {
      console.error("Could not save the device", saveError);
      setError(
        translateBatchError(
          saveError instanceof Error ? saveError.message : "Could not save the device",
          t
        )
      );
      return false;
    } finally {
      setSavingId(null);
    }
  }

  return { data, failed, savingId, error, save };
}

function DeviceInfo({ device, children }: { device: BrewingDevice; children?: ReactNode }) {
  const { t, language } = useTranslation();
  const readings = [
    device.gravity === null ? null : device.gravity.toFixed(3),
    device.temperatureC === null ? null : `${device.temperatureC.toFixed(1)} °C`,
  ].filter(Boolean);
  return (
    <div className="min-w-0 flex-1">
      <p className="break-words font-semibold text-white">{device.name}</p>
      <p className="mt-0.5 text-sm text-white/75">
        {kindLabel(device.kind, t)}
        {readings.length > 0 && (
          <>
            {" · "}
            <UnitAwareText text={readings.join(" · ")} />
          </>
        )}
        {device.targetTemperatureC !== null && (
          <>
            {" · "}
            {t("Target")} <UnitAwareText text={`${device.targetTemperatureC.toFixed(1)} °C`} />
          </>
        )}
      </p>
      <p className="mt-0.5 text-xs text-white/50">
        {device.sharing ? (
          t("Shared now")
        ) : (
          <>
            {device.source === "camera" ? t("Last shared") : t("Last reading")}{" "}
            <time dateTime={device.lastSeenAt}>
              {new Date(device.lastSeenAt).toLocaleString(language === "nb" ? "nb-NO" : "en-GB", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </time>
          </>
        )}
        {device.computerName && ` · ${device.computerName}`}
      </p>
      {children}
      {device.managedByComputer && (
        <p className="mt-1 text-sm text-amber-200">
          {t("Update Batchlogg Connect on the PC to choose the batch here.")}
        </p>
      )}
    </div>
  );
}

// The devices that log to one batch, and the ones that can be connected to it.
export function BatchDevices({ batchId }: { batchId: string }) {
  const { t } = useTranslation();
  const { data, failed, savingId, error, save } = useBrewingDevices(batchId);
  const [choosing, setChoosing] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");

  // The section keeps its place while it loads, so the page does not jump.
  const loading = !data && !failed;
  // Cameras are chosen in the BrewCam section.
  const devices = (data?.devices ?? []).filter((device) => device.source !== "camera");
  const connected = devices.filter((device) => device.batchId === batchId);
  const available = devices.filter((device) => device.batchId !== batchId);
  const hiddenCount = available.filter((device) => device.hidden).length;
  const shown = available
    .filter((device) => showHidden || !device.hidden)
    .map((device) => ({ device, type: categoryLabel(device.kind, t) }))
    .sort((left, right) =>
      left.type.localeCompare(right.type) || left.device.name.localeCompare(right.device.name)
    );
  const types = [...new Set(shown.map(({ type }) => type))];
  // The chosen type can disappear when its last device is connected or hidden.
  const activeType = types.includes(typeFilter) ? typeFilter : "";
  const listed = shown
    .filter(({ type }) => !activeType || type === activeType)
    .map(({ device }) => device);
  const others = data?.others ?? [];

  return (
    <section
      id="connected-devices"
      aria-labelledby="connected-devices-heading"
      className="mb-6 scroll-mt-6 rounded-xl border border-white/10 bg-black/50 p-4 text-center"
    >
      <h3 id="connected-devices-heading" className="text-lg font-semibold text-green-300">
        {t("Devices")}
      </h3>
      {failed && !data ? (
        <p role="status" className="mt-2 text-sm text-amber-200">{t("Devices could not be loaded.")}</p>
      ) : (
        <>
          {connected.length + others.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {connected.map((device) => (
                <li key={device.id} className={`${rowClass} ${cardClass}`}>
                  <DeviceInfo device={device} />
                  <button
                    type="button"
                    disabled={savingId !== null || device.managedByComputer}
                    aria-label={`${t("Disconnect")}: ${device.name}`}
                    onClick={() => void save(device, { batchId: null })}
                    className={buttonClass}
                  >
                    {savingId === device.id ? t("Saving…") : t("Disconnect")}
                  </button>
                </li>
              ))}
              {others.map((device) => (
                <li key={device.id} className={cardClass}>
                  <DeviceInfo device={device}>
                    <p className="mt-1 text-sm text-white/60">{t("Connected by another brewer.")}</p>
                  </DeviceInfo>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm leading-5 text-white/60">
              {loading || devices.length > 0
                ? t("Log readings to this batch automatically.")
                : t("Devices appear here after their first reading reaches Batchlogg.")}{" "}
              {!loading && devices.length === 0 && (
                <Link href="/connect/guides" className="font-semibold text-amber-200 underline underline-offset-4">
                  {t("Setup guides")}
                </Link>
              )}
            </p>
          )}

          {(loading || available.length > 0) && (
            <button
              type="button"
              aria-expanded={choosing}
              aria-controls="available-devices"
              onClick={() => setChoosing((open) => !open)}
              className={`mt-4 ${buttonClass}`}
            >
              {choosing ? t("Close") : t("Connect a device")}
            </button>
          )}
          {choosing && loading && (
            <p id="available-devices" role="status" className="mt-3 text-sm text-white/60">{t("Loading…")}</p>
          )}
          {choosing && available.length > 0 && (
            <div id="available-devices" className="mt-3">
              {types.length > 1 && (
                <div role="group" aria-label={t("Device type")} className="mb-3 flex flex-wrap justify-center gap-2">
                  {["", ...types].map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={activeType === type}
                      onClick={() => setTypeFilter(type)}
                      className={`min-h-11 rounded-full border px-4 text-sm ${
                        activeType === type
                          ? "border-white/60 bg-white/15 font-semibold text-white"
                          : "border-white/20 text-white/70 hover:bg-white/10"
                      }`}
                    >
                      {type || t("All")}
                    </button>
                  ))}
                </div>
              )}
              <ul className="space-y-2">
                {listed.map((device) => (
                  <li key={device.id} className={`${rowClass} ${cardClass}`}>
                    <DeviceInfo device={device}>
                      {device.batchName && (
                        <p className="mt-1 text-sm text-amber-200">
                          {t("Now connected to {batch}").replace("{batch}", () => device.batchName ?? "")}
                        </p>
                      )}
                    </DeviceInfo>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {device.source === "connect" && !device.batchId && (
                        <button
                          type="button"
                          disabled={savingId !== null}
                          aria-label={`${device.hidden ? t("Show") : t("Hide")}: ${device.name}`}
                          onClick={() => void save(device, { hidden: !device.hidden })}
                          className={textButtonClass}
                        >
                          {device.hidden ? t("Show") : t("Hide")}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingId !== null || device.managedByComputer}
                        aria-label={`${device.batchId ? t("Move here") : t("Connect")}: ${device.name}`}
                        onClick={async () => {
                          if (await save(device, { batchId })) setChoosing(false);
                        }}
                        className="min-h-11 rounded-lg border border-green-400/40 bg-green-700 px-4 py-2 text-sm font-semibold hover:bg-green-600 disabled:opacity-60"
                      >
                        {savingId === device.id
                          ? t("Saving…")
                          : device.batchId
                            ? t("Move here")
                            : t("Connect")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {hiddenCount > 0 && (
                <button type="button" onClick={() => setShowHidden((show) => !show)} className={textButtonClass}>
                  {showHidden
                    ? t("Leave out hidden devices")
                    : t("Show hidden devices ({count})").replace("{count}", String(hiddenCount))}
                </button>
              )}
            </div>
          )}
          <DeviceSourceNote />
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
    </section>
  );
}

function DeviceSourceNote() {
  const { t } = useTranslation();
  return (
    <p className="mt-3 text-xs leading-5 text-white/60">
      {t("Devices sync from Batchlogg Connect. Don't see yours? Check that it's connected there.")}
    </p>
  );
}

// The brewer's shared cameras, to choose which ones this batch shows.
export function BatchCameras({ batchId }: { batchId: string }) {
  const { t } = useTranslation();
  const { data, failed, savingId, error, save } = useBrewingDevices(batchId, CAMERA_REFRESH_MS);
  const cameras = (data?.devices ?? []).filter((device) => device.source === "camera" && device.sharing);

  if (!data) {
    return (
      <p role="status" className="text-sm text-white/60">
        {failed ? t("Devices could not be loaded.") : t("Loading…")}
      </p>
    );
  }
  return (
    <>
      {cameras.length > 0 ? (
        <ul className="space-y-2">
          {cameras.map((camera) => {
            const here = camera.batchId === batchId;
            const action = here ? t("Remove from batch") : camera.batchId ? t("Move here") : t("Choose");
            return (
              <li key={camera.id} className={`${rowClass} ${cardClass} text-center`}>
                <DeviceInfo device={camera}>
                  {camera.batchName && !here && (
                    <p className="mt-1 text-sm text-amber-200">
                      {t("Now connected to {batch}").replace("{batch}", () => camera.batchName ?? "")}
                    </p>
                  )}
                </DeviceInfo>
                <button
                  type="button"
                  disabled={savingId !== null}
                  aria-label={`${action}: ${camera.name}`}
                  onClick={() => void save(camera, { batchId: here ? null : batchId })}
                  className={buttonClass}
                >
                  {savingId === camera.id ? t("Saving…") : action}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-white/60">{t("You are not sharing any cameras right now.")}</p>
      )}
      <p className="mt-3 text-xs leading-5 text-white/60">
        {t("Cameras sync from Batchlogg Connect. Don't see yours? Check that it's shared there.")}{" "}
        {t("Everyone with access to this batch can watch the cameras you choose.")}
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
    </>
  );
}

// Every device with its batch, for Settings.
export function DeviceOverview() {
  const { t } = useTranslation();
  const { data, failed, savingId, error, save } = useBrewingDevices();

  if (!data) {
    return failed ? (
      <p role="status" className="text-sm text-amber-200">{t("Devices could not be loaded.")}</p>
    ) : null;
  }
  if (data.devices.length === 0) {
    return (
      <>
        <p className="text-sm text-white/60">
          {t("Devices appear here after their first reading reaches Batchlogg.")}
        </p>
        <DeviceSourceNote />
      </>
    );
  }
  return (
    <>
      <ul className="space-y-2">
        {data.devices.map((device) => (
          <li key={device.id} className="rounded-lg border border-white/10 bg-black/20 p-3">
            <DeviceInfo device={device} />
            <label className="mt-3 flex flex-col gap-1 text-xs text-white/60">
              {t("Batch")}
              <select
                value={device.batchId ?? ""}
                disabled={savingId !== null || device.managedByComputer}
                aria-label={`${t("Batch")}: ${device.name}`}
                onChange={(event) => void save(device, { batchId: event.target.value || null })}
                className="min-h-11 w-full min-w-0 rounded-lg border border-white/20 bg-black/40 px-3 py-2 text-sm text-white disabled:opacity-60"
              >
                <option value="">{t("Not connected to a batch")}</option>
                {data.batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>{batch.name}</option>
                ))}
              </select>
            </label>
          </li>
        ))}
      </ul>
      <DeviceSourceNote />
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
    </>
  );
}
