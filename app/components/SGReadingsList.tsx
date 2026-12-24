"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { useUnits } from "@/app/components/Units";
import {
  readingTemperature,
  type SGReading,
  useSGReadingDeletion,
} from "@/app/components/useSGReadingDeletion";
import {
  type BatchTemperature,
  type BatchTemperatureLog,
  useBatchTemperatures,
} from "@/app/components/useBatchTemperatures";

const DELETE_BUTTON =
  "rounded-lg border border-red-300/30 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300";
const HOVER_ONLY =
  "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100";

function Row({ at, onDelete, children }: { at: string; onDelete: () => void; children: ReactNode }) {
  const { t, language } = useTranslation();
  return (
    <li className="group flex flex-wrap items-center justify-between gap-3">
      <time dateTime={at}>
        {new Date(at).toLocaleString(language === "nb" ? "nb-NO" : "en-GB")}
      </time>
      <span className="font-mono">{children}</span>
      <button type="button" onClick={onDelete} className={`${DELETE_BUTTON} ${HOVER_ONLY}`}>
        {t("Delete")}
      </button>
    </li>
  );
}

// Devices log every hour, so their temperatures are folded away and only drawn when opened.
function DeviceTemperatures({
  device,
  rows,
  format,
  onDelete,
}: {
  device: string;
  rows: BatchTemperature[];
  format: (celsius: number) => string;
  onDelete: BatchTemperatureLog["requestDeletion"];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-3 text-sm" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-green-200">
        {device} ({rows.length})
      </summary>
      {open && (
        <div className="mt-3">
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-2 text-white/75">
            {[...rows].reverse().map((row) => (
              <Row key={row.id} at={row.at} onDelete={() => onDelete({ id: row.id })}>
                {format(row.temperatureC)}
              </Row>
            ))}
          </ul>
          <button type="button" onClick={() => onDelete({ device })} className={`${DELETE_BUTTON} mt-3`}>
            {t("Delete all from this device")}
          </button>
        </div>
      )}
    </details>
  );
}

export default function SGReadingsList({
  batchId,
  readings,
  onDeleted,
  temperatureLog,
  refreshKey = 0,
}: {
  batchId: string;
  readings: SGReading[];
  onDeleted: (readingId: string) => void;
  // Given by the graph, which has already loaded it.
  temperatureLog?: BatchTemperatureLog;
  refreshKey?: number;
}) {
  const { system } = useUnits();
  const imperial = system === "imperial";
  const { requestDeletion, deleteError, dialog } =
    useSGReadingDeletion(batchId, onDeleted);
  const ownLog = useBatchTemperatures(
    temperatureLog ? null : batchId,
    `${refreshKey}:${readings.length}`
  );
  const log = temperatureLog ?? ownLog;
  const formatShown = (value: number) => `${value.toFixed(1)} ${imperial ? "°F" : "°C"}`;
  const format = (celsius: number) => formatShown(imperial ? celsius * 9 / 5 + 32 : celsius);

  const newestFirst =
    readings.length > 1 &&
    Date.parse(readings[0].created_at) > Date.parse(readings[readings.length - 1].created_at);
  const entries = [
    ...readings.map((reading) => ({ at: reading.created_at, reading, temperature: null })),
    ...log.rows
      .filter((row) => row.device === null)
      .map((temperature) => ({ at: temperature.at, reading: null, temperature })),
  ].sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) * (newestFirst ? -1 : 1));
  const devices = [...new Set(log.rows.flatMap((row) => (row.device === null ? [] : [row.device])))];

  return (
    <>
      {(deleteError || log.error) && (
        <p role="alert" className="mb-3 text-sm text-red-300">
          {deleteError || log.error}
        </p>
      )}
      <ul className="space-y-2 text-sm text-white/75">
        {entries.map(({ at, reading, temperature }) => {
          if (temperature) {
            return (
              <Row key={temperature.id} at={at} onDelete={() => log.requestDeletion({ id: temperature.id })}>
                <span className="text-white/55">{format(temperature.temperatureC)}</span>
              </Row>
            );
          }
          const shown = readingTemperature(reading, imperial);
          return (
            <Row key={reading.id} at={at} onDelete={() => requestDeletion(reading)}>
              {Number(reading.sg).toFixed(3)}
              {shown !== null && <span className="ml-2 text-white/55">{formatShown(shown)}</span>}
              {reading.source === "connect" && (
                <span className="ml-2 rounded-full border border-green-300/30 px-2 py-0.5 font-sans text-xs text-green-200">
                  Connect
                </span>
              )}
            </Row>
          );
        })}
      </ul>
      {devices.map((device) => (
        <DeviceTemperatures
          key={device}
          device={device}
          rows={log.rows.filter((row) => row.device === device)}
          format={format}
          onDelete={log.requestDeletion}
        />
      ))}
      {dialog}
      {!temperatureLog && log.dialog}
    </>
  );
}
