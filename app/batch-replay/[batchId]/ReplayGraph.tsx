"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

export type GraphPoint = { time: number; value: number };

const HEIGHT = 260;
const PAD = { top: 14, right: 46, bottom: 26, left: 50 };
const SG_COLOR = "rgb(75, 192, 192)";
const TEMPERATURE_COLOR = "rgb(251, 146, 60)";
// Lines with more points than this come from a device and are drawn without dots.
const MAX_DOTS = 40;

function scale(points: GraphPoint[], smallest: number) {
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max((high - low) * 0.1, smallest);
  return { low: low - pad, high: high + pad };
}

/** Gravity and temperature up to the time that is playing. */
export default function ReplayGraph({
  gravity,
  temperature,
  temperatureUnit,
  start,
  end,
  time,
}: {
  gravity: GraphPoint[];
  temperature: GraphPoint[];
  temperatureUnit: string;
  start: number;
  end: number;
  time: number;
}) {
  const { t } = useTranslation();
  const clipId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const right = temperature.length ? PAD.right : 14;
  const plotWidth = width - PAD.left - right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (at: number) => PAD.left + ((Math.min(end, Math.max(start, at)) - start) / (end - start)) * plotWidth;

  // Drawn once; only the part that is shown changes while it plays.
  const drawing = useMemo(() => {
    const line = (points: GraphPoint[], smallest: number, color: string, dash?: string) => {
      if (!points.length) return null;
      const { low, high } = scale(points, smallest);
      const y = (value: number) => PAD.top + (1 - (value - low) / (high - low)) * plotHeight;
      return {
        ticks: [0.1, 0.5, 0.9].map((part) => ({ value: low + (high - low) * part, y: y(low + (high - low) * part) })),
        node: (
          <g fill={color}>
            <polyline
              points={points.map((point) => `${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ")}
              fill="none"
              stroke={color}
              strokeWidth={2.5}
              strokeDasharray={dash}
              strokeLinejoin="round"
            />
            {points.length <= MAX_DOTS &&
              points.map((point, index) => <circle key={index} cx={x(point.time)} cy={y(point.value)} r={3.5} />)}
          </g>
        ),
      };
    };
    return {
      gravity: line(gravity, 0.002, SG_COLOR),
      temperature: line(temperature, 1, TEMPERATURE_COLOR, "6 4"),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- x depends on these values only
  }, [gravity, temperature, start, end, plotWidth, plotHeight]);

  const playhead = x(time);
  const days = (end - start) / (24 * 60 * 60 * 1000);
  const dayTicks = [0, 0.5, 1].map((part) => ({ part, day: Math.floor(days * part) + 1 }));

  return (
    <div ref={boxRef}>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/75">
        {gravity.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-0.5 w-5" style={{ background: SG_COLOR }} />
            {t("Specific gravity")}
          </span>
        )}
        {temperature.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="w-5 border-t-2 border-dashed" style={{ borderColor: TEMPERATURE_COLOR }} />
            {t("Temperature")} ({temperatureUnit})
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        width="100%"
        height={HEIGHT}
        role="img"
        aria-label={t("Graph of gravity and temperature during the batch")}
        fontSize={11}
      >
        <clipPath id={clipId}>
          <rect x={0} y={0} width={playhead + 4} height={HEIGHT} />
        </clipPath>
        {(drawing.gravity ?? drawing.temperature)?.ticks.map((tick) => (
          <line key={tick.y} x1={PAD.left} x2={width - right} y1={tick.y} y2={tick.y} stroke="rgba(255,255,255,0.1)" />
        ))}
        {drawing.gravity?.ticks.map((tick) => (
          <text key={tick.y} x={PAD.left - 8} y={tick.y + 4} textAnchor="end" fill="rgba(255,255,255,0.6)">
            {tick.value.toFixed(3)}
          </text>
        ))}
        {drawing.temperature?.ticks.map((tick) => (
          <text key={tick.y} x={width - right + 8} y={tick.y + 4} fill="rgba(255,255,255,0.6)">
            {tick.value.toFixed(0)}°
          </text>
        ))}
        {dayTicks
          .filter((tick, index) => index === 0 || tick.day !== dayTicks[index - 1].day)
          .map(({ part, day }) => (
            <text
              key={part}
              x={PAD.left + plotWidth * part}
              y={HEIGHT - 6}
              textAnchor={part === 0 ? "start" : part === 1 ? "end" : "middle"}
              fill="rgba(255,255,255,0.6)"
            >
              {t("Day {day}").replace("{day}", String(day))}
            </text>
          ))}
        <g clipPath={`url(#${clipId})`}>
          {drawing.temperature?.node}
          {drawing.gravity?.node}
        </g>
        <line x1={playhead} x2={playhead} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="rgba(255,255,255,0.55)" />
      </svg>
    </div>
  );
}
