"use client";

import type { CSSProperties, KeyboardEvent } from "react";
import { COAST_LENGTH_KM, projectOntoCoast } from "@/lib/geo/coast";
import { DRIFT_HOURS, SHORE_SOURCES, driftKm, shortBeach, type ShoreSource, type Transport } from "@/lib/model/exposure";
import type { BeachStatusLevel } from "@/lib/sources/beaches";
import type { PanelStation } from "@/lib/stations";
import { SOURCE_COLOR, STATUS_COLORS } from "@/components/status";
import { useSelection } from "@/components/Selection";

/**
 * The cell's coastline straightened into one vertical line, north at the top,
 * ocean on the left like the map. Distances are to scale, so the brown drift
 * bands and the gaps between beaches mean the same kilometres.
 */
const W = 400;
const PX_PER_KM = 18;
const PAD_TOP = 30;
const PAD_BOTTOM = 40;
const H = PAD_TOP + COAST_LENGTH_KM * PX_PER_KM + PAD_BOTTOM;
const SHORE_X = 150;
const LANE_W = 12;
const LANE_STEP = 15;
const LANE_INSET = 8;
const BRACKET_X = 164;
const LABEL_X = 176;
const LABEL_MIN_GAP = 36;
const DOT_R = 4.5;
const RING_R = 8.5;
const HIT_W = 30;
const HIT_H = 12;
/** Light streaks that run down each lane; phase and pace differ so they never line up. */
const STREAKS = [
  { dx: 2.5, phase: 0, pace: 1 },
  { dx: 6, phase: 0.45, pace: 1.3 },
  { dx: 9.5, phase: 0.8, pace: 0.85 },
] as const;
/** A lane shorter than this has no room for a streak to travel. */
const MIN_STREAK_PX = 8;
const STREAK_COLOR = "#f4dcb8";
const SLACK_KM = 0.8;
const SCALE_KM = 5;
/** Seconds for a streak to advance one dash period at the base speed. */
const BASE_PERIOD_S = 1.6;
const BASE_SPEED_MS = 0.3;
const MIN_PERIOD_S = 0.6;
const MAX_PERIOD_S = 6;
const BORDER_KM = projectOntoCoast(-117.1243, 32.5343).alongKm;
const PLAYAS_KM = projectOntoCoast(-117.122, 32.515).alongKm;
const STATUS_ORDER: BeachStatusLevel[] = ["closed", "warning", "advisory", "open"];
const SOURCE_SHORT: Record<string, string> = { "tj-river": "Tijuana River", "punta-bandera": "Punta Bandera" };

const y = (km: number) => PAD_TOP + (COAST_LENGTH_KM - km) * PX_PER_KM;

interface Group {
  name: string;
  stations: (PanelStation & { alongKm: number })[];
  mid: number;
  labelY: number;
}

function groupStations(stations: (PanelStation & { alongKm: number })[]): Group[] {
  const groups: Group[] = [];
  for (const s of stations) {
    const name = shortBeach(s.beach);
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.stations.push(s);
    else groups.push({ name, stations: [s], mid: 0, labelY: 0 });
  }
  for (const g of groups) g.mid = g.stations.reduce((sum, s) => sum + y(s.alongKm), 0) / g.stations.length;
  // Top of the strip first, pushing labels down until none overlap.
  const byY = [...groups].sort((a, b) => a.mid - b.mid);
  byY.forEach((g, i) => {
    g.labelY = i === 0 ? g.mid : Math.max(g.mid, byY[i - 1].labelY + LABEL_MIN_GAP);
  });
  return groups;
}

function laneX(index: number, count: number): number {
  return SHORE_X - LANE_INSET - (count - index) * LANE_STEP;
}

function band(source: ShoreSource, transport: Transport): { fromKm: number; toKm: number } {
  if (transport.direction === "none") return { fromKm: source.alongKm - SLACK_KM, toKm: source.alongKm + SLACK_KM };
  const reach = driftKm(transport.speedMs);
  return transport.direction === "north"
    ? { fromKm: source.alongKm, toKm: Math.min(COAST_LENGTH_KM, source.alongKm + reach) }
    : { fromKm: Math.max(0, source.alongKm - reach), toKm: source.alongKm };
}

function period(speedMs: number): number {
  const p = (BASE_PERIOD_S * BASE_SPEED_MS) / Math.max(Math.abs(speedMs), 0.01);
  return Math.max(MIN_PERIOD_S, Math.min(MAX_PERIOD_S, p));
}

function activate(e: KeyboardEvent, fn: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
}

export default function CoastStrip({ stations, transport }: { stations: PanelStation[]; transport: Transport | null }) {
  const { selectedId, select } = useSelection();
  const cell = stations.filter((s): s is PanelStation & { alongKm: number } => s.alongKm !== null);
  const groups = groupStations(cell);
  const t: Transport = transport ?? { direction: "none", speedMs: 0 };

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="group" aria-label="South Bay coast, Punta Bandera to Coronado">
        <defs>
          {SHORE_SOURCES.map((s) => {
            const fromSource = t.direction === "south" ? { y1: 0, y2: 1 } : { y1: 1, y2: 0 };
            return t.direction === "none" ? (
              <linearGradient key={s.id} id={`drift-${s.id}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={SOURCE_COLOR} stopOpacity="0" />
                <stop offset="0.5" stopColor={SOURCE_COLOR} stopOpacity="0.8" />
                <stop offset="1" stopColor={SOURCE_COLOR} stopOpacity="0" />
              </linearGradient>
            ) : (
              <linearGradient key={s.id} id={`drift-${s.id}`} x1="0" x2="0" {...fromSource}>
                <stop offset="0" stopColor={SOURCE_COLOR} stopOpacity="0.95" />
                <stop offset="0.7" stopColor={SOURCE_COLOR} stopOpacity="0.35" />
                <stop offset="1" stopColor={SOURCE_COLOR} stopOpacity="0" />
              </linearGradient>
            );
          })}
        </defs>

        <text x="10" y="16" className="fill-fog font-mono text-[10px] tracking-[0.08em]">N &#8593;</text>

        {/* International border, where the county's stations stop. */}
        <line x1={SHORE_X - 60} x2={W} y1={y(BORDER_KM)} y2={y(BORDER_KM)} stroke="var(--hair)" strokeDasharray="3 4" />
        <text x={W - 2} y={y(BORDER_KM) - 5} textAnchor="end" className="fill-fog font-mono text-[9.5px] tracking-[0.08em]">US</text>
        <text x={W - 2} y={y(BORDER_KM) + 13} textAnchor="end" className="fill-fog font-mono text-[9.5px] tracking-[0.08em]">MX</text>
        <text x={LABEL_X} y={y(PLAYAS_KM)} className="fill-fog text-[13px] italic">Playas de Tijuana</text>
        <text x={LABEL_X} y={y(PLAYAS_KM) + 14} className="fill-fog font-mono text-[10px]">no county sampling</text>

        {/* Drift bands, one lane per source, on the ocean side. */}
        {SHORE_SOURCES.map((s, i) => {
          const { fromKm, toKm } = band(s, t);
          const x = laneX(i, SHORE_SOURCES.length);
          const top = y(toKm);
          const bottom = y(fromKm);
          const moving = t.direction !== "none";
          // Streaks are drawn from the source outward, so advancing the dash
          // pattern carries them downstream whichever way that is.
          const sourceY = y(s.alongKm);
          const farY = t.direction === "north" ? top : bottom;
          return (
            <g key={s.id}>
              <rect
                x={x}
                y={top}
                width={LANE_W}
                height={Math.max(1, bottom - top)}
                rx="2"
                fill={`url(#drift-${s.id})`}
                className={moving ? undefined : "lane-still"}
              />
              {moving && Math.abs(farY - sourceY) >= MIN_STREAK_PX && (
                <g style={{ "--drift-period": `${period(t.speedMs)}s` } as CSSProperties}>
                  <linearGradient id={`streak-${s.id}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={sourceY} y2={farY}>
                    <stop offset="0" stopColor={STREAK_COLOR} stopOpacity="0.9" />
                    <stop offset="0.75" stopColor={STREAK_COLOR} stopOpacity="0.35" />
                    <stop offset="1" stopColor={STREAK_COLOR} stopOpacity="0" />
                  </linearGradient>
                  {STREAKS.map((streak) => (
                    <line
                      key={streak.dx}
                      x1={x + streak.dx}
                      x2={x + streak.dx}
                      y1={sourceY}
                      y2={farY}
                      stroke={`url(#streak-${s.id})`}
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      className="lane-streak"
                      style={{ animationDelay: `calc(var(--drift-period) * ${-streak.phase})`, animationDuration: `calc(var(--drift-period) * ${streak.pace})` }}
                    />
                  ))}
                </g>
              )}
              <path
                d={`M${SHORE_X} ${y(s.alongKm) - 5} L${SHORE_X + 5} ${y(s.alongKm)} L${SHORE_X} ${y(s.alongKm) + 5} L${SHORE_X - 5} ${y(s.alongKm)} Z`}
                fill={SOURCE_COLOR}
              />
              <line x1={x - 4} x2={SHORE_X - 6} y1={y(s.alongKm)} y2={y(s.alongKm)} stroke={SOURCE_COLOR} strokeOpacity="0.5" />
              <text x={x - 8} y={y(s.alongKm) + 4} textAnchor="end" className="font-mono text-[11px]" fill={SOURCE_COLOR}>
                {SOURCE_SHORT[s.id] ?? s.name}
              </text>
            </g>
          );
        })}

        <line x1={SHORE_X} x2={SHORE_X} y1={y(COAST_LENGTH_KM)} y2={y(0)} stroke="var(--mist)" strokeOpacity="0.55" strokeWidth="1.5" />

        {/* Beaches, bracketed by name, labels pushed apart where they crowd. */}
        {groups.map((g) => {
          const top = Math.min(...g.stations.map((s) => y(s.alongKm)));
          const bottom = Math.max(...g.stations.map((s) => y(s.alongKm)));
          const isSelected = g.stations.some((s) => s.id === selectedId);
          const counts = STATUS_ORDER.map((level) => ({ level, n: g.stations.filter((s) => s.status === level).length })).filter((c) => c.n > 0);
          const representative = g.stations[Math.floor(g.stations.length / 2)];
          const choose = () => select(isSelected ? (g.stations.find((s) => s.id !== selectedId) ?? representative).id : representative.id, "sidebar");
          return (
            <g key={g.name + top}>
              <path
                d={g.stations.length > 1 ? `M${BRACKET_X - 5} ${top} H${BRACKET_X} V${bottom} H${BRACKET_X - 5}` : `M${BRACKET_X - 5} ${top} H${BRACKET_X}`}
                fill="none"
                stroke="var(--hair)"
                strokeWidth="1.2"
              />
              {Math.abs(g.labelY - g.mid) > 1 && (
                <path d={`M${BRACKET_X} ${g.mid} L${LABEL_X - 4} ${g.labelY - 4}`} stroke="var(--hair)" strokeWidth="1" />
              )}
              <g
                role="button"
                tabIndex={0}
                aria-label={`${g.name}: ${counts.map((c) => `${c.n} ${c.level}`).join(", ")}`}
                className="cursor-pointer focus:outline-none [&:focus-visible>text:first-of-type]:underline"
                onClick={choose}
                onKeyDown={(e) => activate(e, choose)}
              >
                <rect x={LABEL_X - 4} y={g.labelY - 16} width={W - LABEL_X} height={32} fill="transparent" />
                <text x={LABEL_X} y={g.labelY} className={`display text-[17px] ${isSelected ? "fill-ink" : "fill-mist"}`}>
                  {g.name}
                </text>
                <text x={LABEL_X} y={g.labelY + 14} className="font-mono text-[10.5px]">
                  {counts.map((c, i) => (
                    <tspan key={c.level} fill={STATUS_COLORS[c.level]}>
                      {i > 0 ? "  " : ""}
                      {c.n} {c.level}
                    </tspan>
                  ))}
                </text>
              </g>
            </g>
          );
        })}

        {cell.map((s) => {
          const cy = y(s.alongKm);
          const isSelected = s.id === selectedId;
          return (
            <g
              key={s.id}
              role="button"
              tabIndex={-1}
              aria-label={`${s.name}, ${s.status}`}
              className="cursor-pointer"
              onClick={() => select(s.id, "sidebar")}
            >
              <title>{`${s.name} (${s.status})`}</title>
              <rect x={SHORE_X - HIT_W / 2} y={cy - HIT_H / 2} width={HIT_W} height={HIT_H} fill="transparent" />
              {isSelected && <circle cx={SHORE_X} cy={cy} r={RING_R} fill="none" stroke="var(--ink)" strokeWidth="1.5" />}
              <circle cx={SHORE_X} cy={cy} r={DOT_R} fill={STATUS_COLORS[s.status]} stroke="var(--abyss)" strokeWidth="1.5" />
            </g>
          );
        })}

        <g transform={`translate(10 ${H - 14})`}>
          <line x1="0" x2={SCALE_KM * PX_PER_KM} y1="0" y2="0" stroke="var(--mist)" strokeOpacity="0.6" />
          <line x1="0" x2="0" y1="-3" y2="3" stroke="var(--mist)" strokeOpacity="0.6" />
          <line x1={SCALE_KM * PX_PER_KM} x2={SCALE_KM * PX_PER_KM} y1="-3" y2="3" stroke="var(--mist)" strokeOpacity="0.6" />
          <text x={SCALE_KM * PX_PER_KM + 6} y="3.5" className="fill-fog font-mono text-[10px]">{SCALE_KM} km</text>
        </g>
      </svg>
      <figcaption className="mt-2 text-xs leading-relaxed text-fog">
        Brown bands show how far water at each source drifts along the beach in {DRIFT_HOURS} hours at the modelled speed. A
        heuristic, not a measured plume. Dots are county stations, coloured by official status.
      </figcaption>
    </figure>
  );
}
