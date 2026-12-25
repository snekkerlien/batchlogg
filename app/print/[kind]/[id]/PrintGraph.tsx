import { useUnits } from "@/app/components/Units";
import { useTranslation } from "@/lib/i18n/useTranslation";

type Point = { time: number; value: number };

const [WIDTH, HEIGHT, LEFT, RIGHT, TOP, BOTTOM] = [700, 210, 46, 654, 10, 182];
const TICKS = [0, 0.25, 0.5, 0.75, 1];

function rangeOf(points: Point[], least: number) {
  const values = points.map((point) => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const extra = Math.max(0, least - (high - low)) / 2;
  return { low: low - extra, high: high + extra };
}

/** Gravity as a solid line and temperature as a dashed one, so it can be read without colors. */
export default function PrintGraph({ gravity, temperature }: { gravity: Point[]; temperature: Point[] }) {
  const { t, language } = useTranslation();
  const { system } = useUnits();
  const imperial = system === "imperial";
  const degrees = imperial ? temperature.map((point) => ({ ...point, value: (point.value * 9) / 5 + 32 })) : temperature;
  const times = [...gravity, ...degrees].map((point) => point.time);
  const from = Math.min(...times);
  const span = Math.max(Math.max(...times) - from, 1);
  const x = (time: number) => LEFT + ((time - from) / span) * (RIGHT - LEFT);
  const y = (share: number) => BOTTOM - share * (BOTTOM - TOP);
  const path = (points: Point[], { low, high }: { low: number; high: number }) =>
    points.map((point) => `${x(point.time).toFixed(1)},${y((point.value - low) / (high - low)).toFixed(1)}`).join(" ");
  const gravityRange = rangeOf(gravity, 0.01);
  const temperatureRange = degrees.length > 1 ? rangeOf(degrees, 4) : null;
  const at = ({ low, high }: { low: number; high: number }, share: number) => low + share * (high - low);

  return (
    <figure>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label={t("Gravity and temperature over time")} fontSize="11" fill="#111">
        {TICKS.map((share) => (
          <g key={share}>
            <line x1={LEFT} x2={RIGHT} y1={y(share)} y2={y(share)} stroke="#ccc" strokeWidth="0.6" />
            <text x={LEFT - 5} y={y(share) + 4} textAnchor="end">{at(gravityRange, share).toFixed(3)}</text>
            {temperatureRange && <text x={RIGHT + 5} y={y(share) + 4}>{at(temperatureRange, share).toFixed(1)}°</text>}
            <text x={LEFT + share * (RIGHT - LEFT)} y={HEIGHT - 10} textAnchor="middle">
              {new Date(from + share * span).toLocaleDateString(language === "nb" ? "nb-NO" : "en-GB", { day: "numeric", month: "short" })}
            </text>
          </g>
        ))}
        {temperatureRange && <polyline points={path(degrees, temperatureRange)} fill="none" stroke="#666" strokeWidth="1" strokeDasharray="5 3" />}
        <polyline points={path(gravity, gravityRange)} fill="none" stroke="#111" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      <figcaption className="muted">
        ── {t("Gravity")}{temperatureRange && <> &nbsp; - - - {t("Temperature")} ({imperial ? "°F" : "°C"})</>}
      </figcaption>
    </figure>
  );
}
