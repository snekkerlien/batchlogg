"use client";

import { useEffect, useRef, useState } from "react";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  type ActiveElement,
  type TooltipItem,
} from "chart.js";
import { Line } from "react-chartjs-2";
import SGReadingsList from "@/app/components/SGReadingsList";
import { useUnits } from "@/app/components/Units";
import {
  readingTemperature,
  type SGReading,
  useSGReadingDeletion,
} from "@/app/components/useSGReadingDeletion";
import { useBatchTemperatures } from "@/app/components/useBatchTemperatures";
import { useTranslation } from "@/lib/i18n/useTranslation";

const DEVICE_COLORS = ["rgb(248, 113, 113)", "rgb(192, 132, 252)", "rgb(250, 204, 21)", "rgb(96, 165, 250)"];

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);

interface BatchSGChartProps {
  readings: SGReading[];
  batchId: string;
  onDeleted: (readingId: string) => void;
  // Changed by the page after saving a temperature without gravity.
  refreshKey?: number;
}

export default function BatchSGChart({
  readings,
  batchId,
  onDeleted,
  refreshKey = 0,
}: BatchSGChartProps) {
  const { t, language } = useTranslation();
  const { system } = useUnits();
  const imperial = system === "imperial";
  const temperatureUnit = imperial ? "°F" : "°C";
  const temperatures = readings.map((reading) => readingTemperature(reading, imperial));
  const hasReadingTemperature = temperatures.some((value) => value !== null);
  const temperatureLog = useBatchTemperatures(batchId, `${refreshKey}:${readings.length}`);
  const deviceTemperatures = temperatureLog.rows;
  const deviceNames = [...new Set(deviceTemperatures.map((row) => row.device))];
  const hasTemperature = hasReadingTemperature || deviceNames.length > 0;
  // Readings are evenly spaced, unless temperatures logged in between need a real time axis.
  const timed = deviceNames.length > 0;
  const locale = language === "nb" ? "nb-NO" : "en-GB";
  const times = timed
    ? [
        ...readings.map((reading) => Date.parse(reading.created_at)),
        ...deviceTemperatures.map((row) => Date.parse(row.at)),
      ]
    : [];
  const firstTime = times.reduce((first, time) => Math.min(first, time), Infinity);
  const lastTime = times.reduce((last, time) => Math.max(last, time), -Infinity);
  const isShort = lastTime - firstTime < 3 * 24 * 60 * 60 * 1000;
  const readingPoints = (values: (number | null)[]) =>
    timed
      ? values.map((value, index) => ({ x: Date.parse(readings[index].created_at), y: value ?? NaN }))
      : values;
  const [selected, setSelected] = useState<{
    id: string;
    x: number;
    y: number;
    pinned: boolean;
  } | null>(null);
  const graphRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const mouseInsideRef = useRef(false);
  const hoverCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { requestDeletion, deleteError, dialog } = useSGReadingDeletion(
    batchId,
    (readingId) => {
      setSelected(null);
      onDeleted(readingId);
    }
  );
  const selectedReading = readings.find((reading) => reading.id === selected?.id);

  useEffect(() => {
    if (!selected) return;

    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !graphRef.current?.contains(event.target)) {
        mouseInsideRef.current = false;
        setSelected(null);
      }
    }

    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [selected]);

  useEffect(() => () => {
    if (hoverCloseRef.current !== null) clearTimeout(hoverCloseRef.current);
  }, []);

  function cancelHoverClose() {
    if (hoverCloseRef.current !== null) {
      clearTimeout(hoverCloseRef.current);
      hoverCloseRef.current = null;
    }
  }

  function scheduleHoverClose() {
    cancelHoverClose();
    hoverCloseRef.current = setTimeout(() => {
      if (!popupRef.current?.matches(":hover, :focus-within")) {
        setSelected((current) => current?.pinned ? current : null);
      }
      hoverCloseRef.current = null;
    }, 200);
  }

  function selectPoint(elements: ActiveElement[], chart: ChartJS, pinned: boolean) {
    if (!pinned && !mouseInsideRef.current) return;
    const point = elements[0];
    const isReading = point && point.datasetIndex < (hasReadingTemperature ? 2 : 1);
    const reading = isReading ? readings[point.index] : undefined;
    if (!point || !reading) {
      if (pinned) {
        cancelHoverClose();
        setSelected(null);
      } else {
        scheduleHoverClose();
      }
      return;
    }
    cancelHoverClose();
    const x = Math.max(15, Math.min(85, (point.element.x / chart.width) * 100));
    const y = Math.max(0, Math.min(85, (point.element.y / chart.height) * 100));
    setSelected((current) => {
      if (!pinned && current?.pinned) return current;
      if (
        current?.id === reading.id &&
        current.x === x &&
        current.y === y &&
        current.pinned === pinned
      ) return current;
      return { id: reading.id, x, y, pinned };
    });
  }

  return (
    <>
      <div
        ref={graphRef}
        className="relative h-72 sm:aspect-[2/1] sm:h-auto"
        onMouseEnter={() => { mouseInsideRef.current = true; }}
        onMouseLeave={() => {
          mouseInsideRef.current = false;
          scheduleHoverClose();
        }}
      >
        <Line
          data={{
            labels: readings.map((reading) =>
              new Date(reading.created_at).toLocaleDateString(locale)
            ),
            datasets: [
              {
                label: t("Specific gravity"),
                data: readingPoints(readings.map((reading) => Number(reading.sg))),
                borderColor: "rgb(75, 192, 192)",
                backgroundColor: "rgb(75, 192, 192)",
                tension: 0,
                pointRadius: 4,
                pointHoverRadius: 6,
                pointHitRadius: 14,
                yAxisID: "y",
              },
              ...(hasReadingTemperature
                ? [
                    {
                      label: `${t("Temperature")} (${temperatureUnit})`,
                      data: readingPoints(temperatures),
                      borderColor: "rgb(251, 146, 60)",
                      backgroundColor: "rgb(251, 146, 60)",
                      borderDash: [6, 4],
                      tension: 0,
                      pointRadius: 2,
                      pointHoverRadius: 4,
                      pointHitRadius: 10,
                      spanGaps: true,
                      yAxisID: "y1",
                    },
                  ]
                : []),
              ...deviceNames.map((device, index) => ({
                label: `${device ?? t("Manual temperature")} (${temperatureUnit})`,
                data: deviceTemperatures
                  .filter((row) => row.device === device)
                  .map((row) => ({
                    x: Date.parse(row.at),
                    y: imperial ? row.temperatureC * 9 / 5 + 32 : row.temperatureC,
                  })),
                borderColor: DEVICE_COLORS[index % DEVICE_COLORS.length],
                backgroundColor: DEVICE_COLORS[index % DEVICE_COLORS.length],
                borderWidth: 2,
                tension: 0,
                pointRadius: device === null ? 3 : 0,
                pointHoverRadius: 4,
                pointHitRadius: 6,
                yAxisID: "y1",
              })),
            ],
          }}
          options={{
            responsive: true,
            maintainAspectRatio: false,
            onHover: (_event, elements, chart) => selectPoint(elements, chart, false),
            onClick: (_event, elements, chart) => selectPoint(elements, chart, true),
            plugins: {
              legend: {
                display: hasTemperature,
                labels: { color: "rgba(255, 255, 255, 0.75)", boxHeight: 2 },
              },
              tooltip: {
                callbacks: {
                  ...(timed
                    ? {
                        title: (items: TooltipItem<"line">[]) =>
                          items[0]
                            ? new Date(Number(items[0].parsed.x)).toLocaleString(locale, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })
                            : "",
                      }
                    : {}),
                  label: (context) =>
                    context.dataset.yAxisID === "y1"
                      ? `${Number(context.parsed.y).toFixed(1)} ${temperatureUnit}`
                      : Number(context.parsed.y).toFixed(3),
                },
              },
            },
            scales: {
              ...(timed
                ? {
                    x: {
                      type: "linear" as const,
                      min: firstTime,
                      max: lastTime,
                      ticks: {
                        maxTicksLimit: 8,
                        maxRotation: 45,
                        callback: (value: string | number) =>
                          new Date(Number(value)).toLocaleString(locale, {
                            day: "numeric",
                            month: "short",
                            ...(isShort ? { hour: "2-digit", minute: "2-digit" } : {}),
                          }),
                      },
                    },
                  }
                : {}),
              y: {
                ticks: {
                  callback: (value) => Number(value).toFixed(3),
                },
              },
              ...(hasTemperature
                ? {
                    y1: {
                      position: "right" as const,
                      grid: { drawOnChartArea: false },
                      ticks: {
                        callback: (value: string | number) => `${Number(value).toFixed(0)}${temperatureUnit}`,
                      },
                    },
                  }
                : {}),
            },
          }}
        />
        {selected && selectedReading && (
          <div
            ref={popupRef}
            className="absolute z-10 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-white/20 bg-zinc-900 p-2 text-sm shadow-lg"
            style={{ left: `${selected.x}%`, top: `${selected.y}%` }}
            onMouseEnter={cancelHoverClose}
            onMouseLeave={scheduleHoverClose}
          >
            <span className="whitespace-nowrap font-mono">
              {Number(selectedReading.sg).toFixed(3)}
            </span>
            <button
              type="button"
              onClick={() => requestDeletion(selectedReading)}
              aria-label={`${t("Delete gravity reading")}: ${Number(selectedReading.sg).toFixed(3)}, ${new Date(selectedReading.created_at).toLocaleString(language === "nb" ? "nb-NO" : "en-GB")}`}
              className="min-h-11 rounded-lg border border-red-300/30 px-3 text-xs font-semibold text-red-200 hover:bg-red-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300"
            >
              {t("Delete")}
            </button>
          </div>
        )}
      </div>
      {deleteError && (
        <p role="alert" className="mt-3 text-sm text-red-300">{deleteError}</p>
      )}
      {dialog}
      {temperatureLog.dialog}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-green-200 underline">
          {t("Recorded readings")}
        </summary>
        <div className="mt-3">
          <SGReadingsList
            batchId={batchId}
            readings={readings}
            onDeleted={onDeleted}
            temperatureLog={temperatureLog}
          />
        </div>
      </details>
    </>
  );
}
