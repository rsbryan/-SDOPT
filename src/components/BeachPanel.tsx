"use client";

import { describeExposure, exposureAt, shortBeach, type ExposureKind, type Transport } from "@/lib/model/exposure";
import type { OutlookPoint } from "@/lib/model/outlook";
import { exposureRuns } from "@/lib/model/runs";
import { daysSince, type PanelStation } from "@/lib/stations";
import { formatLocalDate } from "@/lib/format";
import { EXPOSURE_COLORS, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { useSelection } from "@/components/Selection";

const TZ = "America/Los_Angeles";
/** A partial first day narrower than this would print its label under the next one. */
const MIN_DAY_LABEL_GAP_PERCENT = 8;
const RIBBON_LABEL: Partial<Record<ExposureKind, string>> = {
  downstream: "downstream of a source",
  atSource: "at a source",
  clear: "upstream",
  slack: "nearly still",
};

function weekday(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
}

function localDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function statusLine(s: PanelStation, nowIso: string): string {
  if (!s.since) return s.status === "open" ? "No active advisory" : "The county lists no start date";
  const days = daysSince(s.since, nowIso);
  return `${STATUS_LABELS[s.status]} since ${formatLocalDate(s.since)}, ${days} day${days === 1 ? "" : "s"}`;
}

function Ribbon({ alongKm, points }: { alongKm: number; points: OutlookPoint[] }) {
  const runs = exposureRuns(alongKm, points);
  if (runs.length === 0) return null;
  const start = new Date(runs[0].start).getTime();
  const span = new Date(runs[runs.length - 1].end).getTime() - start;
  const days: { left: number; label: string }[] = [];
  let last = "";
  for (const p of points) {
    const d = localDay(p.time);
    if (d === last) continue;
    last = d;
    days.push({ left: ((new Date(p.time).getTime() - start) / span) * 100, label: weekday(p.time) });
  }
  const kinds = [...new Set(runs.map((r) => r.value))];
  return (
    <div className="mt-5">
      <div className="eyebrow">Next five days at this beach</div>
      <div className="relative mt-2 flex h-3 overflow-hidden rounded-sm" role="img" aria-label="Exposure by time over the next five days">
        {runs.map((r) => (
          <div
            key={r.start}
            style={{
              width: `${((new Date(r.end).getTime() - new Date(r.start).getTime()) / span) * 100}%`,
              background: EXPOSURE_COLORS[r.value],
            }}
            title={`${RIBBON_LABEL[r.value] ?? r.value}, from ${weekday(r.start)}`}
          />
        ))}
      </div>
      <div className="relative mt-1 h-4">
        {days
          .filter((d, i) => i === days.length - 1 || days[i + 1].left - d.left >= MIN_DAY_LABEL_GAP_PERCENT)
          .map((d) => (
          <span key={d.label + d.left} className="num absolute text-[10px] text-fog" style={{ left: `${d.left}%` }}>
            {d.label}
          </span>
          ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-mist">
        {kinds.map((k) => (
          <span key={k}>
            <i className="legend-dot" style={{ background: EXPOSURE_COLORS[k] }} />
            {RIBBON_LABEL[k] ?? k}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function BeachPanel({
  stations,
  transport,
  points,
  nowIso,
}: {
  stations: PanelStation[];
  transport: Transport | null;
  points: OutlookPoint[];
  nowIso: string;
}) {
  const { selectedId, select } = useSelection();
  const station = stations.find((s) => s.id === selectedId) ?? stations[0];
  if (!station) return null;
  const cell = stations.filter((s) => s.alongKm !== null);
  const rest = stations.filter((s) => s.alongKm === null);
  const exposure = transport ? describeExposure(exposureAt(station.alongKm, transport), transport) : null;

  return (
    <section aria-labelledby="beach-heading">
      <label htmlFor="beach-select" className="eyebrow block">
        Your beach
      </label>
      <select
        id="beach-select"
        className="beach-select mt-2"
        value={station.id}
        onChange={(e) => select(e.target.value, "sidebar")}
      >
        <optgroup label="Silver Strand cell, south to north">
          {cell.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}, {shortBeach(s.beach)}
            </option>
          ))}
        </optgroup>
        <optgroup label="Rest of the county">
          {rest.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}, {shortBeach(s.beach)}
            </option>
          ))}
        </optgroup>
      </select>

      <div className="mt-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="beach-heading" className="display text-2xl leading-tight">
            {station.name}
          </h2>
          <p className="truncate text-sm text-mist">{station.beach}</p>
        </div>
        <span
          className="num shrink-0 rounded-[3px] px-2 py-1 text-xs font-medium uppercase tracking-[0.06em] text-abyss"
          style={{ background: STATUS_COLORS[station.status] }}
        >
          {STATUS_LABELS[station.status]}
        </span>
      </div>
      <p className="num mt-1 text-xs text-fog">{statusLine(station, nowIso)}</p>

      {exposure && (
        <div className="mt-4 border-l-2 pl-3" style={{ borderColor: EXPOSURE_COLORS[exposureAt(station.alongKm, transport!).kind] }}>
          <div className="text-[15px] font-semibold">{exposure.title}</div>
          <p className="mt-1 text-sm leading-relaxed text-mist">{exposure.detail}</p>
        </div>
      )}

      {station.alongKm !== null && points.length > 0 && <Ribbon alongKm={station.alongKm} points={points} />}

      <p className="mt-4 text-xs leading-relaxed text-fog">
        The county status is the call on whether to go in the water. Everything else here is context for why.
      </p>
    </section>
  );
}
