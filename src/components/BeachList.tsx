import type { BeachStatusLevel } from "@/lib/sources/beaches";
import type { PanelStation } from "@/lib/stations";
import { shortBeach } from "@/lib/model/exposure";
import { STATUS_COLORS, STATUS_LABELS } from "@/components/status";
import { formatLocalDate } from "@/lib/format";

const LEVELS: BeachStatusLevel[] = ["closed", "warning", "advisory", "open"];

interface Props {
  stations: PanelStation[] | null;
  error?: string;
}

function Row({ s }: { s: PanelStation }) {
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLORS[s.status] }} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{s.name}</span>
        <span className="block truncate text-xs text-fog">{shortBeach(s.beach)}</span>
      </span>
      <span className="num shrink-0 text-right text-xs text-mist">
        {STATUS_LABELS[s.status]}
        {s.since && <span className="block text-fog">since {formatLocalDate(s.since)}</span>}
      </span>
    </li>
  );
}

/** County stations outside the cell: the flagged ones up front, the rest folded away. */
export default function BeachList({ stations, error }: Props) {
  if (!stations) {
    return (
      <section>
        <div className="eyebrow">County beach status</div>
        <p className="mt-2 text-sm text-mist">Unavailable{error ? `: ${error}` : "."}</p>
      </section>
    );
  }
  const rest = stations.filter((s) => s.alongKm === null);
  const flagged = rest.filter((s) => s.status !== "open");
  const open = rest.filter((s) => s.status === "open");
  const counts = LEVELS.map((level) => ({ level, n: rest.filter((s) => s.status === level).length })).filter((c) => c.n > 0);
  return (
    <section>
      <div className="eyebrow">Rest of the county</div>
      <p className="num mt-2 text-sm">
        {counts.map((c, i) => (
          <span key={c.level} style={{ color: STATUS_COLORS[c.level] }}>
            {i > 0 && <span className="text-fog"> · </span>}
            {c.n} {c.level}
          </span>
        ))}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-fog">
        Outside the plume&rsquo;s cell, closures and advisories usually follow local runoff and rain. Official status from San
        Diego County DEH, south to north.
      </p>
      {flagged.length > 0 && (
        <ul className="mt-2 divide-y divide-hair">
          {flagged.map((s) => (
            <Row key={s.id} s={s} />
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <details className="group mt-2">
          <summary className="cursor-pointer list-none py-2 text-sm text-mist hover:text-ink">
            <span className="group-open:hidden">Show {open.length} open stations</span>
            <span className="hidden group-open:inline">Hide open stations</span>
          </summary>
          <ul className="divide-y divide-hair">
            {open.map((s) => (
              <Row key={s.id} s={s} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
