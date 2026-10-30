import type { RiverFlow } from "@/lib/sources/river";
import { cmsToCfs } from "@/lib/sources/river";
import { formatLocalDateTime } from "@/lib/format";

const HIGH_FLOW_CFS = 50;
const MODERATE_FLOW_CFS = 5;

interface Props {
  flow: RiverFlow | null;
  error?: string;
}

function describe(cfs: number): string {
  if (cfs >= HIGH_FLOW_CFS) return "High flow: the river is delivering a large sewage and stormwater load to the ocean.";
  if (cfs >= MODERATE_FLOW_CFS) return "Moderate flow: sustained dry-weather discharge reaching the estuary mouth.";
  return "Low flow: little river input right now. Punta Bandera is likely the dominant source.";
}

function sparklinePath(samples: RiverFlow["samples"], width: number, height: number): string {
  if (samples.length < 2) return "";
  const max = Math.max(...samples.map((s) => s.cms), 0.01);
  return samples
    .map((s, i) => {
      const x = (i / (samples.length - 1)) * width;
      const y = height - (s.cms / max) * height;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export default function RiverCard({ flow, error }: Props) {
  if (!flow) {
    return (
      <section className="card">
        <h2 className="card-title">Tijuana River flow</h2>
        <p className="text-sm text-slate-400">Unavailable{error ? `: ${error}` : "."}</p>
      </section>
    );
  }
  const cfs = cmsToCfs(flow.latest.cms);
  return (
    <section className="card">
      <h2 className="card-title">Tijuana River flow</h2>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div>
          <div className="text-2xl font-semibold">
            {cfs.toFixed(cfs < 10 ? 1 : 0)} <span className="text-sm font-normal text-slate-400">cfs</span>
          </div>
          <div className="text-xs text-slate-500">at the border, {formatLocalDateTime(flow.latest.time)}</div>
        </div>
        <svg viewBox="0 0 120 32" className="h-8 w-32 text-cyan-400" aria-label="72 hour flow trend">
          <path d={sparklinePath(flow.samples, 120, 30)} fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </div>
      <p className="mt-2 text-sm text-slate-300">{describe(cfs)}</p>
      <p className="mt-2 text-xs text-slate-500">IBWC gauge 11013300, provisional 15-minute telemetry.</p>
    </section>
  );
}
