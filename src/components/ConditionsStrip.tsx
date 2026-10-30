import type { TidePredictions } from "@/lib/sources/tides";
import type { WindForecast } from "@/lib/sources/wind";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import { compassLabel } from "@/lib/geo/angles";
import { formatLocalDateTime, formatLocalTime, metresToFeet, msToKnots } from "@/lib/format";

interface Props {
  tides: TidePredictions | null;
  wind: WindForecast | null;
  currents: CurrentGrid | null;
  now: string;
  tideError?: string;
  windError?: string;
}

function nextTides(t: TidePredictions, now: string) {
  const cutoff = new Date(now).getTime();
  return t.events.filter((e) => new Date(e.time).getTime() >= cutoff).slice(0, 2);
}

function currentWind(w: WindForecast, now: string) {
  const cutoff = new Date(now).getTime();
  return w.hours.find((h) => new Date(h.time).getTime() <= cutoff && new Date(h.time).getTime() + 3600_000 > cutoff);
}

export default function ConditionsStrip({ tides, wind, currents, now, tideError, windError }: Props) {
  const upcoming = tides ? nextTides(tides, now) : [];
  const w = wind ? currentWind(wind, now) : null;
  return (
    <section>
      <div className="eyebrow">Tide, wind and offshore currents</div>
      <dl className="mt-3 grid grid-cols-3 divide-x divide-hair text-sm">
        <div className="min-w-0 pr-3">
          <dt className="text-xs text-fog">Tide</dt>
          {upcoming.length ? (
            upcoming.map((e) => (
              <dd key={e.time} className="num mt-0.5">
                {e.type === "H" ? "High" : "Low"} {metresToFeet(e.heightM).toFixed(1)} ft
                <span className="block text-xs text-fog">{formatLocalTime(e.time)}</span>
              </dd>
            ))
          ) : (
            <dd className="mt-0.5 text-xs text-mist">{tideError ?? "No upcoming predictions"}</dd>
          )}
        </div>
        <div className="min-w-0 px-3">
          <dt className="text-xs text-fog">Wind</dt>
          {w ? (
            <dd className="mt-0.5">
              <span className="num">{w.fromDeg === null ? "Calm" : `${msToKnots(w.speedMs).toFixed(0)} kt ${compassLabel(w.fromDeg)}`}</span>
              <span className="block text-xs text-fog">{w.shortForecast}</span>
            </dd>
          ) : (
            <dd className="mt-0.5 text-xs text-mist">{windError ?? "No current forecast"}</dd>
          )}
        </div>
        <div className="min-w-0 pl-3">
          <dt className="text-xs text-fog">HF radar</dt>
          {currents ? (
            <dd className="mt-0.5">
              {currents.resolutionKm} km grid
              <span className="num block text-xs text-fog">{formatLocalDateTime(currents.time)}</span>
            </dd>
          ) : (
            <dd className="mt-0.5 text-xs text-mist">Unavailable</dd>
          )}
        </div>
      </dl>
    </section>
  );
}
