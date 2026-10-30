import BeachList from "@/components/BeachList";
import ConditionsStrip from "@/components/ConditionsStrip";
import MapLegend from "@/components/MapLegend";
import MapPanel from "@/components/MapPanel";
import RiverCard from "@/components/RiverCard";
import TransportCard from "@/components/TransportCard";
import { getConditions } from "@/lib/conditions";
import { formatLocalDateTime } from "@/lib/format";
import RefreshConditions from "@/components/RefreshConditions";

// Live data belongs to the request, not the deployment's build-time snapshot.
export const dynamic = "force-dynamic";

export default async function Home() {
  const c = await getConditions();
  const grid = c.currents.ok ? c.currents.data : null;
  const stations = c.beaches.ok ? c.beaches.data.stations : [];

  return (
    <main className="flex min-h-screen flex-col lg:h-screen lg:flex-row">
      <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
        <MapPanel grid={grid} stations={stations} />
        <MapLegend />
        {!c.currents.ok && (
          <div className="absolute bottom-3 left-3 rounded bg-red-950/80 px-2 py-1 text-xs text-red-200">
            Currents unavailable: {c.currents.error}
          </div>
        )}
      </div>
      <aside className="flex w-full flex-col gap-3 overflow-y-auto p-3 lg:w-[380px] lg:border-l lg:border-slate-800">
        <RefreshConditions />
        <TransportCard
          outlook={c.outlook.ok ? c.outlook.data : null}
          buoy={c.waves.ok ? c.waves.data : null}
          error={c.outlook.ok ? undefined : c.outlook.error}
        />
        <ConditionsStrip
          tides={c.tides.ok ? c.tides.data : null}
          wind={c.wind.ok ? c.wind.data : null}
          currents={grid}
          now={c.fetchedAt}
          tideError={c.tides.ok ? undefined : c.tides.error}
          windError={c.wind.ok ? undefined : c.wind.error}
        />
        <RiverCard flow={c.river.ok ? c.river.data : null} error={c.river.ok ? undefined : c.river.error} />
        <BeachList status={c.beaches.ok ? c.beaches.data : null} error={c.beaches.ok ? undefined : c.beaches.error} />
        <footer className="px-1 pb-2 text-xs text-slate-600">
          Updated {formatLocalDateTime(c.fetchedAt)}. Data: SCCOOS / NOAA HF radar, CDIP buoys and MOP model, NOAA CO-OPS, NWS, IBWC,
          San Diego County DEH. Context only; swim decisions belong to the county status.
        </footer>
      </aside>
    </main>
  );
}
