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
    <section className="grid grid-cols-3 gap-2">
      <div className="card">
        <div className="dt">Tide</div>
        {upcoming.length ? (
          upcoming.map((e) => (
            <div key={e.time} className="text-sm">
              {e.type === "H" ? "High" : "Low"} {metresToFeet(e.heightM).toFixed(1)} ft
              <span className="text-slate-500"> {formatLocalTime(e.time)}</span>
            </div>
          ))
        ) : (
          <div className="text-xs text-slate-400">{tideError ?? "No upcoming predictions"}</div>
        )}
      </div>
      <div className="card">
        <div className="dt">Wind</div>
        {w ? (
          <div className="text-sm">
            {w.fromDeg === null ? "Calm" : `${msToKnots(w.speedMs).toFixed(0)} kt from ${compassLabel(w.fromDeg)}`}
            <div className="text-xs text-slate-500">{w.shortForecast}</div>
          </div>
        ) : (
          <div className="text-xs text-slate-400">{windError ?? "No current forecast"}</div>
        )}
      </div>
      <div className="card">
        <div className="dt">Surface currents</div>
        {currents ? (
          <div className="text-sm">
            HF radar 1 km
            <div className="text-xs text-slate-500">{formatLocalDateTime(currents.time)}</div>
          </div>
        ) : (
          <div className="text-sm text-slate-500">n/a</div>
        )}
      </div>
    </section>
  );
}
