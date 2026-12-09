import { SOURCE_COLOR, SPEED_RAMP, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { msToKmh } from "@/lib/format";
import { DRIFT_HOURS } from "@/lib/model/exposure";
import type { BeachStatusLevel } from "@/lib/sources/beaches";

const LEVELS: BeachStatusLevel[] = ["open", "advisory", "warning", "closed"];

export default function MapLegend({ modelled, measured }: { modelled: boolean; measured: boolean }) {
  const source = modelled ? (measured ? "ocean model with HF radar where it reports" : "ocean model") : "HF radar";
  return (
    <div className="pointer-events-none absolute bottom-8 left-3 max-w-[calc(100%-1.5rem)] rounded-md border border-hair bg-abyss/85 px-2.5 py-2 text-[10.5px] text-mist backdrop-blur sm:px-3 sm:py-2.5 sm:text-[11px]">
      <div className="hidden sm:block">
        Surface currents by speed, {source}
        <div className="mt-1 flex h-1.5 overflow-hidden rounded-full">
          {SPEED_RAMP.map((band) => (
            <i key={band.fromMs} className="flex-1" style={{ background: `rgb(${band.rgb})` }} />
          ))}
        </div>
        <div className="num mt-0.5 flex justify-between text-[9.5px] text-fog">
          <span>still</span>
          <span>{msToKmh(SPEED_RAMP[SPEED_RAMP.length - 1].fromMs).toFixed(1)}+ km/h</span>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:mt-1">
        <svg width="22" height="8" aria-hidden stroke={SOURCE_COLOR} strokeWidth="1.6" strokeLinecap="round">
          <path d="M1 2.5h6" />
          <path d="M9 5.5h6" opacity="0.7" />
          <path d="M16 2.5h5" opacity="0.4" />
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
