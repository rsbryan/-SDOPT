import { SEAGLASS, SOURCE_COLOR, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { DRIFT_HOURS } from "@/lib/model/exposure";
import type { BeachStatusLevel } from "@/lib/sources/beaches";

const LEVELS: BeachStatusLevel[] = ["open", "advisory", "warning", "closed"];

export default function MapLegend() {
  return (
    <div className="pointer-events-none absolute bottom-8 left-3 max-w-[calc(100%-1.5rem)] rounded-md border border-hair bg-abyss/85 px-2.5 py-2 text-[10.5px] text-mist backdrop-blur sm:px-3 sm:py-2.5 sm:text-[11px]">
      <div className="hidden items-center gap-2 sm:flex">
        <svg width="22" height="6" aria-hidden>
          <path d="M1 3h20" stroke={SEAGLASS} strokeWidth="1.5" strokeDasharray="5 3" />
        </svg>
        Surface currents, HF radar (stops ~2 km offshore)
      </div>
      <div className="flex items-center gap-2 sm:mt-1">
        <svg width="22" height="6" aria-hidden>
          <path d="M1 3h20" stroke={SOURCE_COLOR} strokeWidth="4" strokeLinecap="round" />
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
