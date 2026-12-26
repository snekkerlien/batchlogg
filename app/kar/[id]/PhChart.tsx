"use client";

import { Chart as ChartJS, Legend, LinearScale, LineElement, PointElement, Tooltip } from "chart.js";
import { Line } from "react-chartjs-2";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { type PhReading, SAFE_PH } from "@/lib/recipes/vegetables";

ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Legend);

const GRID = "rgba(255, 255, 255, 0.1)";
const TEXT = "rgba(255, 255, 255, 0.7)";

/** The pH day by day, with the lines it should get below. */
export default function PhChart({ readings, start, target }: { readings: PhReading[]; start: string; target: number | null }) {
  const { t } = useTranslation();
  const first = Math.min(new Date(start).getTime(), new Date(readings[0].time).getTime());
  const points = readings.map(({ ph, time }) => ({ x: (new Date(time).getTime() - first) / 86_400_000, y: ph }));
  const lastDay = Math.max(1, Math.ceil(points[points.length - 1].x));
  const level = (label: string, y: number, color: string) => ({
    label, data: [{ x: 0, y }, { x: lastDay, y }], borderColor: color, backgroundColor: color, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, pointHitRadius: 0,
  });

  return (
    <div className="h-64 rounded-lg border border-white/10 bg-black/40 p-3">
      <Line
        aria-label={t("Graph of the pH")}
        data={{
          datasets: [
            { label: "pH", data: points, borderColor: "rgb(74, 222, 128)", backgroundColor: "rgb(74, 222, 128)", pointRadius: 4, pointHitRadius: 14, tension: 0 },
            level(t("Safe limit"), SAFE_PH, "rgb(251, 191, 36)"),
            ...(target === null ? [] : [level(t("Target pH"), target, "rgb(147, 197, 253)")]),
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { type: "linear", min: 0, max: lastDay, title: { display: true, text: t("Days"), color: TEXT }, ticks: { color: TEXT, precision: 0 }, grid: { color: GRID } },
            y: { suggestedMin: 3, suggestedMax: 6, ticks: { color: TEXT }, grid: { color: GRID } },
          },
          plugins: {
            legend: { labels: { color: TEXT, boxHeight: 2 } },
            tooltip: {
              callbacks: {
                title: ([item]) => `${t("Day")} ${Math.floor(item?.parsed.x ?? 0)}`,
                label: (item) => `${item.dataset.label}: ${item.parsed.y}`,
              },
            },
          },
        }}
      />
    </div>
  );
}
