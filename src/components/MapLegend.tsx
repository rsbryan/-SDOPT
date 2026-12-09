import { SEAGLASS, SOURCE_COLOR, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { DRIFT_HOURS } from "@/lib/model/exposure";
import type { BeachStatusLevel } from "@/lib/sources/beaches";

const LEVELS: BeachStatusLevel[] = ["open", "advisory", "warning", "closed"];

export default function MapLegend() {
  return (
    <div className="pointer-events-none absolute bottom-8 left-3 max-w-[calc(100%-1.5rem)] rounded-md border border-hair bg-abyss/85 px-2.5 py-2 text-[10.5px] text-mist backdrop-blur sm:px-3 sm:py-2.5 sm:text-[11px]">
      <div className="hidden items-center gap-2 sm:flex">
        <svg width="22" height="8" aria-hidden>
          <defs>
            <linearGradient id="legend-trail">
              <stop offset="0" stopColor={SEAGLASS} stopOpacity="0" />
              <stop offset="1" stopColor={SEAGLASS} />
            </linearGradient>
          </defs>
          <rect x="1" y="3.25" width="20" height="1.5" rx="0.75" fill="url(#legend-trail)" />
        </svg>
        Surface currents, HF radar (stops ~2 km offshore)
      </div>
      <div className="flex items-center gap-2 sm:mt-1">
        <svg width="22" height="8" aria-hidden fill={SOURCE_COLOR}>
          <circle cx="3" cy="4" r="2.4" />
          <circle cx="9.5" cy="3" r="1.9" opacity="0.75" />
          <circle cx="15" cy="5" r="1.5" opacity="0.5" />
          <circle cx="20" cy="3.5" r="1.1" opacity="0.3" />
        </svg>
        {DRIFT_HOURS} h surfzone drift from each source (heuristic)
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
        {LEVELS.map((level) => (
          <span key={level}>
            <i className="legend-dot" style={{ background: STATUS_COLORS[level] }} />
            {STATUS_LABELS[level].toLowerCase()}
          </span>
        ))}
      </div>
    </div>
  );
}
