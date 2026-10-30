import type { WaveReport } from "@/lib/conditions";
import type { TransportOutlook } from "@/lib/model/outlook";
import type { AlongshoreDirection } from "@/lib/model/longshore";
import { compassLabel } from "@/lib/geo/angles";
import { formatLocalDateTime, metresToFeet, msToKmh } from "@/lib/format";
import TransportForecast from "@/components/TransportForecast";

interface Props {
  outlook: TransportOutlook | null;
  buoy: WaveReport | null;
  error?: string;
}

function headline(direction: AlongshoreDirection): string {
  if (direction === "north") return "Northward";
  if (direction === "south") return "Southward";
  return "Weak";
}

function explanation(direction: AlongshoreDirection): string {
  if (direction === "north") {
    return "Waves are arriving from south of the shore normal, pushing surfzone water north from the Tijuana River and Punta Bandera toward Imperial Beach, Silver Strand and Coronado.";
  }
  if (direction === "south") {
    return "Waves are arriving from north of the shore normal, pushing surfzone water south toward Playas de Tijuana. Imperial Beach is less exposed to the river plume under these conditions.";
  }
  return "Wave energy is close to shore-normal, so the surfzone conveyor is weak. Local sources and tides dominate.";
}

interface Summary {
  direction: AlongshoreDirection;
  speedMs: number;
  hs: number;
  tp: number;
  dp: number;
  caption: string;
}

function summarize({ outlook, buoy }: Props): Summary | null {
  if (outlook) {
    const { now } = outlook;
    return {
      direction: now.estimate.direction,
      speedMs: now.estimate.speedMs,
      hs: now.hs,
      tp: now.tp,
      dp: now.dp,
      caption: `${outlook.siteName}, ${formatLocalDateTime(now.time)}. CDIP MOP nearshore model at 10 m depth, including sheltering by Point Loma and the Coronado Islands. Speed from Komar-Inman on the modelled alongshore radiation stress. Not a surfzone model.`,
    };
  }
  if (buoy) {
    const { spectrum, longshore } = buoy;
    return {
      direction: longshore.direction,
      speedMs: longshore.speedMs,
      hs: spectrum.hs,
      tp: spectrum.tp,
      dp: spectrum.dp,
      caption: `${spectrum.stationName} buoy, ${formatLocalDateTime(spectrum.time)}. Nearshore model unavailable; deep-water estimate without headland sheltering. Not a surfzone model.`,
    };
  }
  return null;
}

export default function TransportCard(props: Props) {
  const s = summarize(props);
  if (!s) {
    return (
      <section className="card">
        <h2 className="card-title">Surfzone transport</h2>
        <p className="text-sm text-slate-400">Wave data unavailable{props.error ? `: ${props.error}` : "."}</p>
      </section>
    );
  }
  const rotation = s.direction === "south" ? 180 : 0;
  const speedKmh = Math.abs(msToKmh(s.speedMs));
  return (
    <section className="card">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="card-title">Surfzone transport</h2>
        <span className="badge">Heuristic</span>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <div
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-cyan-500/15 text-3xl text-cyan-300"
          style={{ transform: `rotate(${rotation}deg)`, opacity: s.direction === "none" ? 0.4 : 1 }}
          aria-hidden
        >
          &uarr;
        </div>
        <div>
          <div className="text-xl font-semibold">{headline(s.direction)}</div>
          <div className="text-sm text-slate-400">about {speedKmh.toFixed(1)} km/h along the beach</div>
        </div>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-slate-300">{explanation(s.direction)}</p>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="dt">Waves</dt>
          <dd>{metresToFeet(s.hs).toFixed(1)} ft</dd>
        </div>
        <div>
          <dt className="dt">Period</dt>
          <dd>{s.tp.toFixed(0)} s</dd>
        </div>
        <div>
          <dt className="dt">From</dt>
          <dd>
            {compassLabel(s.dp)} {s.dp.toFixed(0)}&deg;
          </dd>
        </div>
      </dl>
      {props.outlook && <TransportForecast points={props.outlook.points} />}
      <p className="mt-3 text-xs text-slate-500">{s.caption}</p>
    </section>
  );
}
