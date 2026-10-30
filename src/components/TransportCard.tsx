import type { WaveReport } from "@/lib/conditions";
import type { TransportOutlook } from "@/lib/model/outlook";
import { compassLabel } from "@/lib/geo/angles";
import { formatLocalDateTime, metresToFeet } from "@/lib/format";
import { SHORE_NORMAL_DEG } from "@/lib/config";
import TransportForecast from "@/components/TransportForecast";

interface Props {
  outlook: TransportOutlook | null;
  buoy: WaveReport | null;
  error?: string;
}

interface Summary {
  hs: number;
  tp: number;
  dp: number;
  caption: string;
}

function summarize({ outlook, buoy }: Props): Summary | null {
  if (outlook) {
    const { now } = outlook;
    return {
      hs: now.hs,
      tp: now.tp,
      dp: now.dp,
      caption: `${outlook.siteName}, ${formatLocalDateTime(now.time)}. CDIP MOP nearshore model at 10 m depth, which includes sheltering by Point Loma and the Coronado Islands. Speed from Komar and Inman (1970) on the modelled alongshore radiation stress. Not a surfzone model: no beach profile, wind, tide or bar.`,
    };
  }
  if (buoy) {
    const { spectrum } = buoy;
    return {
      hs: spectrum.hs,
      tp: spectrum.tp,
      dp: spectrum.dp,
      caption: `${spectrum.stationName} buoy, ${formatLocalDateTime(spectrum.time)}. The nearshore model is unavailable, so this is a deep-water estimate without headland sheltering. Not a surfzone model.`,
    };
  }
  return null;
}

/** Signed angle of approach from the shore normal; positive means from the south side. */
function approach(dp: number): number {
  return ((dp - SHORE_NORMAL_DEG + 540) % 360) - 180;
}

export default function TransportCard(props: Props) {
  const s = summarize(props);
  if (!s) {
    return (
      <section>
        <div className="eyebrow">The waves behind it</div>
        <p className="mt-2 text-sm text-mist">Wave data unavailable{props.error ? `: ${props.error}` : "."}</p>
      </section>
    );
  }
  const angle = approach(s.dp);
  const side = Math.abs(angle) < 1 ? "straight onshore" : `${Math.abs(angle).toFixed(0)}° ${angle < 0 ? "south" : "north"} of straight onshore`;
  return (
    <section>
      <div className="eyebrow">The waves behind it</div>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs text-fog">Height</dt>
          <dd className="num mt-0.5 text-lg">{metresToFeet(s.hs).toFixed(1)} ft</dd>
        </div>
        <div>
          <dt className="text-xs text-fog">Period</dt>
          <dd className="num mt-0.5 text-lg">{s.tp.toFixed(0)} s</dd>
        </div>
        <div>
          <dt className="text-xs text-fog">From</dt>
          <dd className="num mt-0.5 text-lg">
            {compassLabel(s.dp)} {s.dp.toFixed(0)}&deg;
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-sm leading-relaxed text-mist">
        The beach faces {SHORE_NORMAL_DEG}&deg;, so these waves arrive {side}. Waves from the south side of that line
        push surfzone water north toward Imperial Beach; waves from the north side push it south toward Mexico.
      </p>
      {props.outlook && <TransportForecast points={props.outlook.points} />}
      <p className="mt-3 text-xs leading-relaxed text-fog">{s.caption}</p>
    </section>
  );
}
