import type { RiverFlow } from "@/lib/sources/river";
import { cmsToCfs } from "@/lib/sources/river";
import { formatLocalDateTime } from "@/lib/format";
import { SOURCE_COLOR } from "@/components/status";

const HIGH_FLOW_CFS = 50;
const MODERATE_FLOW_CFS = 5;
const SPARK_W = 140;
const SPARK_H = 36;

interface Props {
  flow: RiverFlow | null;
  error?: string;
}

function describe(cfs: number): string {
  if (cfs >= HIGH_FLOW_CFS) return "High flow: the river is delivering a large sewage and stormwater load to the ocean.";
  if (cfs >= MODERATE_FLOW_CFS) return "Moderate flow: sustained dry-weather discharge is reaching the estuary mouth.";
  return "Low flow: little river input right now, so Punta Bandera is likely the larger source.";
}

function sparkline(samples: RiverFlow["samples"]): { line: string; area: string } {
  if (samples.length < 2) return { line: "", area: "" };
  const max = Math.max(...samples.map((s) => s.cms), 0.01);
  const pts = samples.map((s, i) => [(i / (samples.length - 1)) * SPARK_W, SPARK_H - 2 - (s.cms / max) * (SPARK_H - 4)]);
  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return { line, area: `${line} L${SPARK_W} ${SPARK_H} L0 ${SPARK_H} Z` };
}

export default function RiverCard({ flow, error }: Props) {
  if (!flow) {
    return (
      <section>
        <div className="eyebrow">Tijuana River at the border</div>
        <p className="mt-2 text-sm text-mist">Unavailable{error ? `: ${error}` : "."}</p>
      </section>
    );
  }
  const cfs = cmsToCfs(flow.latest.cms);
  const spark = sparkline(flow.samples);
  return (
    <section>
      <div className="eyebrow">Tijuana River at the border</div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div>
          <div className="display text-4xl leading-none">
            {cfs.toFixed(cfs < 10 ? 1 : 0)}
            <span className="ml-1 font-mono text-sm font-normal text-mist">cfs</span>
          </div>
          <div className="num mt-1 text-xs text-fog">{formatLocalDateTime(flow.latest.time)}</div>
        </div>
        <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} className="h-9 w-36" role="img" aria-label="72 hour flow trend">
          <defs>
            <linearGradient id="river-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={SOURCE_COLOR} stopOpacity="0.35" />
              <stop offset="1" stopColor={SOURCE_COLOR} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={spark.area} fill="url(#river-fill)" />
          <path d={spark.line} fill="none" stroke={SOURCE_COLOR} strokeWidth="1.5" />
        </svg>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-mist">{describe(cfs)}</p>
      <p className="mt-1 text-xs text-fog">IBWC gauge 11013300, provisional 15-minute telemetry, last 72 hours.</p>
    </section>
  );
}
