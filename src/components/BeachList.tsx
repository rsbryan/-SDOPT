import type { BeachStation, BeachStatus } from "@/lib/sources/beaches";
import { STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { formatLocalDate } from "@/lib/format";

const NORTH_LIMIT_LAT = 32.80;

interface Props {
  status: BeachStatus | null;
  error?: string;
}

function southCounty(stations: BeachStation[]): BeachStation[] {
  return stations
    .filter((s) => s.lat < NORTH_LIMIT_LAT)
    .sort((a, b) => a.lat - b.lat);
}

export default function BeachList({ status, error }: Props) {
  if (!status) {
    return (
      <section className="card">
        <h2 className="card-title">County beach status</h2>
        <p className="text-sm text-slate-400">Unavailable{error ? `: ${error}` : "."}</p>
      </section>
    );
  }
  const stations = southCounty(status.stations);
  const closed = stations.filter((s) => s.status === "closed").length;
  return (
    <section className="card">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="card-title">County beach status</h2>
        <span className="text-xs text-slate-500">{closed} of {stations.length} closed</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Official status from San Diego County DEH, south to north. This is the authoritative call on
        whether to swim.
      </p>
      <ul className="mt-3 divide-y divide-slate-800">
        {stations.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2 text-sm">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: STATUS_COLORS[s.status] }}
              aria-label={STATUS_LABELS[s.status]}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{s.name}</span>
              <span className="block truncate text-xs text-slate-500">{s.beach}</span>
            </span>
            <span className="text-right text-xs text-slate-400">
              <span className="block">{STATUS_LABELS[s.status]}</span>
              {s.activeEvents[0] && (
                <span className="block text-slate-600">since {formatLocalDate(s.activeEvents[0].issued)}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
