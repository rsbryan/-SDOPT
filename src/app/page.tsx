import BeachList from "@/components/BeachList";
import BeachPanel from "@/components/BeachPanel";
import CoastStrip from "@/components/CoastStrip";
import ConditionsStrip from "@/components/ConditionsStrip";
import MapLegend from "@/components/MapLegend";
import MapPanel from "@/components/MapPanel";
import Masthead from "@/components/Masthead";
import NowHeadline from "@/components/NowHeadline";
import RiverCard from "@/components/RiverCard";
import { SelectionProvider } from "@/components/Selection";
import TransportCard from "@/components/TransportCard";
import { getConditions } from "@/lib/conditions";
import { currentTransport } from "@/lib/model/current";
import { sampleableQuads } from "@/lib/particles";
import { toPanelStations } from "@/lib/stations";

// Live data belongs to the request, not the deployment's build-time snapshot.
export const dynamic = "force-dynamic";

/** Imperial Beach Pier: the station most people mean when they ask about the plume. */
const DEFAULT_STATION_CODE = "EH-030";
/**
 * Share of the radar grid's squares that carry data, below which the map says
 * so. A good hour fills well over this even though part of the grid is land.
 */
const THIN_RADAR_SHARE = 0.15;

export default async function Home() {
  const c = await getConditions();
  const grid = c.currents.ok ? c.currents.data : null;
  const radarShare = grid ? sampleableQuads(grid) / ((grid.lons.length - 1) * (grid.lats.length - 1)) : 0;
  const stations = c.beaches.ok ? c.beaches.data.stations : [];
  const panelStations = toPanelStations(stations);
  const transport = currentTransport(c);
  const points = c.outlook.ok ? c.outlook.data.points : [];
  const defaultId =
    stations.find((s) => s.stationId === DEFAULT_STATION_CODE)?.id ??
    panelStations.find((s) => s.alongKm !== null)?.id ??
    null;

  return (
    <SelectionProvider ids={panelStations.map((s) => s.id)} defaultId={defaultId}>
      <main className="flex min-h-screen flex-col lg:h-screen lg:flex-row">
        {/* On a phone the answer comes before the map; on a desktop it heads the sidebar. */}
        <div className="divide-y divide-hair lg:hidden [&>*]:px-5 [&>*]:py-5">
          <Masthead fetchedAt={c.fetchedAt} />
          <NowHeadline transport={transport} stations={panelStations} error={c.outlook.ok ? undefined : c.outlook.error} />
        </div>
        <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
          <MapPanel grid={grid} stations={stations} transport={transport} />
          <MapLegend />
          {grid && radarShare < THIN_RADAR_SHARE && (
            <div className="absolute left-3 top-3 max-w-[calc(100%-4rem)] rounded-md border border-hair bg-abyss/85 px-2.5 py-1.5 text-xs text-mist backdrop-blur">
              <span className="text-advisory">Thin radar coverage this hour.</span> Only {Math.max(1, Math.round(radarShare * 100))}% of
              the offshore grid reported, so most of the ocean is blank.
            </div>
          )}
          {!c.currents.ok && (
            <div className="absolute left-3 top-3 max-w-[calc(100%-4rem)] rounded-md border border-hair bg-abyss/85 px-2.5 py-1.5 text-xs text-mist backdrop-blur">
              <span className="text-warning">Offshore radar is offline.</span> The plume drift along the beach is still modelled.
              <span className="num block text-[11px] text-fog">{c.currents.error}</span>
            </div>
          )}
        </div>
        <aside className="flex w-full flex-col overflow-y-auto bg-abyss lg:w-[460px] lg:border-l lg:border-hair wide:w-[920px] wide:flex-row wide:overflow-hidden">
          {/* One scrolling column, or on a very wide screen two: the cell on the left, the detail on the right. */}
          <div className="divide-y divide-hair wide:w-1/2 wide:overflow-y-auto wide:border-r wide:border-hair [&>*]:px-5 [&>*]:py-5">
            <div className="hidden lg:block">
              <Masthead fetchedAt={c.fetchedAt} />
            </div>
            <div className="hidden lg:block">
              <NowHeadline transport={transport} stations={panelStations} error={c.outlook.ok ? undefined : c.outlook.error} />
            </div>
            {panelStations.length > 0 ? (
              <div>
                <CoastStrip stations={panelStations} transport={transport} />
              </div>
            ) : null}
          </div>
          <div className="divide-y divide-hair border-t border-hair wide:w-1/2 wide:overflow-y-auto wide:border-t-0 [&>*]:px-5 [&>*]:py-5">
            {panelStations.length > 0 ? (
              <BeachPanel stations={panelStations} transport={transport} points={points} nowIso={c.fetchedAt} />
            ) : (
              <section>
                <div className="eyebrow">County beach status</div>
                <p className="mt-2 text-sm text-mist">Unavailable{c.beaches.ok ? "." : `: ${c.beaches.error}`}</p>
              </section>
            )}
            <TransportCard
              outlook={c.outlook.ok ? c.outlook.data : null}
              buoy={c.waves.ok ? c.waves.data : null}
              error={c.outlook.ok ? undefined : c.outlook.error}
            />
            <RiverCard flow={c.river.ok ? c.river.data : null} error={c.river.ok ? undefined : c.river.error} />
            <ConditionsStrip
              tides={c.tides.ok ? c.tides.data : null}
              wind={c.wind.ok ? c.wind.data : null}
              currents={grid}
              now={c.fetchedAt}
              tideError={c.tides.ok ? undefined : c.tides.error}
              windError={c.wind.ok ? undefined : c.wind.error}
            />
            <BeachList stations={c.beaches.ok ? panelStations : null} error={c.beaches.ok ? undefined : c.beaches.error} />
            <footer className="text-xs leading-relaxed text-fog">
              Data: SCCOOS and NOAA HF radar, CDIP buoys and the MOP nearshore model, NOAA CO-OPS tides, NWS wind, IBWC river
              telemetry, San Diego County DEH beach status. Every feed loads on its own, so one outage only blanks its own
              section. SDOPT never says whether it is safe to swim; the county does.
            </footer>
          </div>
        </aside>
      </main>
    </SelectionProvider>
  );
}
