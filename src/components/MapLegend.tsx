import { SOURCE_COLOR, STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import type { BeachStatusLevel } from "@/lib/sources/beaches";

const LEVELS: BeachStatusLevel[] = ["open", "advisory", "warning", "closed"];

export default function MapLegend() {
  return (
    <div className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-1.5rem)] rounded-lg bg-slate-950/80 p-3 text-xs text-slate-300 backdrop-blur sm:max-w-xs">
      <div className="text-sm font-semibold text-slate-100">South Bay plume tracker</div>
      <p className="mt-1 hidden sm:block">
        Animated lines are observed surface currents from the SCCOOS HF radar network. Coverage stops
        about 2 km from shore, so the surfzone conveyor that moves sewage along the beach is not shown.
      </p>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {LEVELS.map((level) => (
          <span key={level}>
            <i className="legend-dot" style={{ background: STATUS_COLORS[level] }} />
            {STATUS_LABELS[level].toLowerCase()}
          </span>
        ))}
        <span>
          <i className="legend-dot" style={{ background: SOURCE_COLOR }} />
          source
        </span>
      </div>
    </div>
  );
}
