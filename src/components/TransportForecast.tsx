import type { OutlookPoint } from "@/lib/model/outlook";
import { directionRuns } from "@/lib/model/runs";
import { msToKmh } from "@/lib/format";
import { SEAGLASS, SOURCE_COLOR } from "@/components/status";

const WIDTH = 360;
const HEIGHT = 76;
const AXIS_Y = HEIGHT / 2;
const MAX_SPEED_MS = 0.6;
/** A partial first day narrower than this would print its label under the next one. */
const MIN_DAY_LABEL_GAP = 26;
const TZ = "America/Los_Angeles";

interface Props {
  points: OutlookPoint[];
}

function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
}

function turnLabel(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d);
  const hour = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric" }).format(d);
  return `${day} ${hour}`;
}

function localDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

const MAX_RUNS_IN_SENTENCE = 3;
const RUN_WORDS = { north: "north", south: "south", none: "nearly still" } as const;

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The next few turns in plain words, "North until Mon 7 AM, then nearly still
 * until Mon 1 PM, then north". Later turns are left to the chart.
 */
function sentence(points: OutlookPoint[]): string {
  const runs = directionRuns(points);
  if (runs.length === 1) return `${capitalize(RUN_WORDS[runs[0].value])} for all five days`;
  const parts = runs.slice(0, MAX_RUNS_IN_SENTENCE).map((r, i) => {
    const lead = i ? "then " : "";
    const last = i === MAX_RUNS_IN_SENTENCE - 1 || i === runs.length - 1;
    return last ? `${lead}${RUN_WORDS[r.value]}` : `${lead}${RUN_WORDS[r.value]} until ${turnLabel(r.end)}`;
  });
  return capitalize(parts.join(", "));
}

export default function TransportForecast({ points }: Props) {
  if (points.length === 0) return null;
  const slot = WIDTH / points.length;
  const dayStarts: { x: number; label: string }[] = [];
  let lastDay = "";
  points.forEach((p, i) => {
    const d = localDay(p.time);
    if (d !== lastDay) {
      dayStarts.push({ x: i * slot, label: dayLabel(p.time) });
      lastDay = d;
    }
  });
  const peak = points.reduce((m, p) => Math.max(m, Math.abs(p.estimate.speedMs)), 0);
  return (
    <div className="mt-5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="eyebrow">Five-day transport</div>
        <div className="text-[10.5px] text-fog">
          <span style={{ color: SOURCE_COLOR }}>up</span> north, <span style={{ color: SEAGLASS }}>down</span> south
        </div>
      </div>
      <p className="mt-1 text-sm text-ink">{sentence(points)}.</p>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + 14}`} className="mt-2 w-full" role="img" aria-label={`Longshore transport forecast, peak ${msToKmh(peak).toFixed(1)} km/h`}>
        <line x1="0" x2={WIDTH} y1={AXIS_Y} y2={AXIS_Y} stroke="var(--hair)" strokeWidth="1" />
        {points.map((p, i) => {
          const v = Math.max(-1, Math.min(1, p.estimate.speedMs / MAX_SPEED_MS));
          const h = Math.max(1, Math.abs(v) * (AXIS_Y - 4));
          const yTop = v >= 0 ? AXIS_Y - h : AXIS_Y;
          return (
            <rect
              key={p.time}
              x={i * slot + 1}
              y={yTop}
              width={Math.max(1, slot - 2)}
              height={h}
              rx="1"
              fill={v >= 0 ? SOURCE_COLOR : SEAGLASS}
              opacity={p.estimate.direction === "none" ? 0.35 : 0.9}
            />
          );
        })}
        {dayStarts.map((d, i) => (
          <g key={d.label + d.x}>
            <line x1={d.x} x2={d.x} y1={0} y2={HEIGHT} stroke="var(--hair)" strokeWidth="1" strokeDasharray="2 3" />
            {(i === dayStarts.length - 1 || dayStarts[i + 1].x - d.x >= MIN_DAY_LABEL_GAP) && (
              <text x={d.x + 3} y={HEIGHT + 11} className="fill-fog font-mono text-[10px]">
                {d.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
