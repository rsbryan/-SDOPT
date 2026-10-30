import type { OutlookPoint } from "@/lib/model/outlook";

const WIDTH = 340;
const HEIGHT = 72;
const AXIS_Y = HEIGHT / 2;
const MAX_SPEED_MS = 0.6;
const NORTH_COLOR = "#22d3ee";
const SOUTH_COLOR = "#f59e0b";
const TZ = "America/Los_Angeles";

interface Props {
  points: OutlookPoint[];
}

function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
}

function localDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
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
  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between">
        <div className="dt">5 day outlook</div>
        <div className="text-[10px] text-slate-500">
          <span style={{ color: NORTH_COLOR }}>up</span> north, <span style={{ color: SOUTH_COLOR }}>down</span> south
        </div>
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + 14}`} className="mt-1 w-full" role="img" aria-label="Longshore transport forecast">
        <line x1="0" x2={WIDTH} y1={AXIS_Y} y2={AXIS_Y} stroke="#334155" strokeWidth="1" />
        {points.map((p, i) => {
          const v = Math.max(-1, Math.min(1, p.estimate.speedMs / MAX_SPEED_MS));
          const h = Math.abs(v) * (AXIS_Y - 4);
          const y = v >= 0 ? AXIS_Y - h : AXIS_Y;
          return (
            <rect
              key={p.time}
              x={i * slot + 1}
              y={y}
              width={Math.max(1, slot - 2)}
              height={h}
              fill={v >= 0 ? NORTH_COLOR : SOUTH_COLOR}
              opacity={0.85}
            />
          );
        })}
        {dayStarts.map((d) => (
          <g key={d.label + d.x}>
            <line x1={d.x} x2={d.x} y1={0} y2={HEIGHT} stroke="#1e293b" strokeWidth="1" />
            <text x={d.x + 3} y={HEIGHT + 11} fill="#64748b" fontSize="10">
              {d.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
