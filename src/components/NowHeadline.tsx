import { cellSummary, type Transport } from "@/lib/model/exposure";
import type { PanelStation } from "@/lib/stations";

const ARROW_ROTATION = { north: 0, south: 180, none: 90 } as const;

export default function NowHeadline({
  transport,
  stations,
  error,
  when,
}: {
  transport: Transport | null;
  stations: PanelStation[];
  error?: string;
  /** Set when the headline describes an hour other than now, e.g. "Fri 3 PM". */
  when?: string;
}) {
  if (!transport) {
    return (
      <section>
        <div className="eyebrow">{when ?? "Right now"}</div>
        <p className="display mt-2 text-2xl">Wave data is unavailable</p>
        <p className="mt-1 text-sm text-mist">{error ?? "Both wave feeds failed."} County status below is unaffected.</p>
      </section>
    );
  }
  const cell = stations.flatMap((s) => (s.alongKm === null ? [] : [{ beach: s.beach, alongKm: s.alongKm }]));
  const copy = cellSummary(transport, cell);
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <div className="eyebrow">{when ? `In the surfzone, ${when}` : "Right now in the surfzone"}</div>
        <span className="tag">Heuristic</span>
      </div>
      <div className="mt-3 flex items-start gap-3">
        <svg
          viewBox="0 0 24 24"
          className="mt-1 h-7 w-7 shrink-0 text-plume"
          style={{ transform: `rotate(${ARROW_ROTATION[transport.direction]}deg)` }}
          aria-hidden
        >
          {transport.direction === "none" ? (
            <path d="M5 12h14M5 8h14M5 16h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          ) : (
            <path d="M12 20V5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
        <div className="min-w-0">
          <h1 className="display text-[1.9rem] leading-[1.05]">{copy.title}</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-mist">{copy.detail}</p>
        </div>
      </div>
    </section>
  );
}
