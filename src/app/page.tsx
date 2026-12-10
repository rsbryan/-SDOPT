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
import { composeField } from "@/lib/model/field";
import { getRecentConditions } from "@/lib/conditions";
import { formatLocalDateTime } from "@/lib/format";
import { currentTransport } from "@/lib/model/current";
import { resolveViewTime, transportAt } from "@/lib/model/viewTime";
import { oceanModelAt } from "@/lib/sources/oceanModel";
import TimeBar from "@/components/TimeBar";
import { sampleableQuads } from "@/lib/particles";
import { toPanelStations } from "@/lib/stations";

// Live data belongs to the request, not the deployment's build-time snapshot.
export const dynamic = "force-dynamic";

/** Imperial Beach Pier: the station most people mean when they ask about the plume. */
const DEFAULT_STATION_CODE = "EH-030";

export default async function Home({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const [c, query] = await Promise.all([getRecentConditions(), searchParams]);
  const nowMs = Date.parse(c.fetchedAt);
  const model = c.oceanModel.ok ? c.oceanModel.data : null;
  const modelWindow = model ? { firstMs: Date.parse(model.times[0]), lastMs: Date.parse(model.times[model.times.length - 1]) } : null;
  const view = resolveViewTime(query.t, nowMs, modelWindow);
  // The radar is a measurement of this hour; it has nothing to say about another.
  const radar = c.currents.ok && view.live ? c.currents.data : null;
  const modelNow = model ? oceanModelAt(model, view.timeMs) : null;
  const field = modelNow ? composeField(modelNow, radar) : radar;
  const when = view.live ? undefined : formatLocalDateTime(new Date(view.timeMs).toISOString());
  const radarShare = radar ? sampleableQuads(radar) / ((radar.lons.length - 1) * (radar.lats.length - 1)) : 0;
  const stations = c.beaches.ok ? c.beaches.data.stations : [];
  const panelStations = toPanelStations(stations);
  const transport =
    view.live || !c.outlook.ok
      ? currentTransport(c)
      : transportAt([...c.outlook.data.past, ...c.outlook.data.points], view.timeMs);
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
          <NowHeadline transport={transport} stations={panelStations} error={c.outlook.ok ? undefined : c.outlook.error} when={when} />
        </div>
        <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
          <MapPanel grid={field} stations={stations} transport={transport} />
          <MapLegend modelled={model !== null} measured={radar !== null} />
          {modelWindow && modelNow && (
            <TimeBar
              {...modelWindow}
              timeMs={view.timeMs}
              live={view.live}
              nowMs={nowMs}
              modelTime={modelNow.wide.time}
              radarTime={radar?.time ?? null}
            />
          )}
          {!model && (
            <div className="absolute left-3 top-3 max-w-[calc(100%-4rem)] rounded-md border border-hair bg-abyss/85 px-2.5 py-1.5 text-xs text-mist backdrop-blur">
              <span className="text-warning">The ocean model is offline.</span>{" "}
              {radar
                ? `Showing HF radar only, which reported ${Math.max(1, Math.round(radarShare * 100))}% of its grid this hour.`
                : "The HF radar is too, so there are no currents to show. The plume drift along the beach is still modelled."}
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
              <NowHeadline transport={transport} stations={panelStations} error={c.outlook.ok ? undefined : c.outlook.error} when={when} />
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
              currents={radar}
              now={c.fetchedAt}
              tideError={c.tides.ok ? undefined : c.tides.error}
              windError={c.wind.ok ? undefined : c.wind.error}
            />
            <BeachList stations={c.beaches.ok ? panelStations : null} error={c.beaches.ok ? undefined : c.beaches.error} />
            <footer className="text-xs leading-relaxed text-fog">
              Data: Open-Meteo marine currents (Mercator Ocean model), SCCOOS and NOAA HF radar, CDIP buoys and the MOP nearshore model, NOAA CO-OPS tides, NWS wind, IBWC river
              telemetry, San Diego County DEH beach status. Every feed loads on its own, so one outage only blanks its own
              section. SDOPT never says whether it is safe to swim; the county does.
            </footer>
          </div>
        </aside>
      </main>
    </SelectionProvider>
  );
}
