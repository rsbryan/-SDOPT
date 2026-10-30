# SDOPT

South Bay plume tracker: surface currents, swell-driven surfzone transport, and
official beach status for the San Diego and Tijuana coast, on one page.

It answers the question the existing tools make hard: **where is the sewage
going right now, and why does it hit Imperial Beach but not Ocean Beach?**

## What it shows

- **Animated surface currents** from the SCCOOS/NOAA HF radar network, drawn as
  advected particles. Coverage stops roughly 2 km offshore, which is stated on
  the map, because the surfzone conveyor that actually moves sewage along the
  beach is not in this dataset.
- **Surfzone transport direction** north or south, the mechanism that explains
  why south swell carries the Tijuana River and Punta Bandera plumes north to
  Imperial Beach, Silver Strand and Coronado, and why northwest swell sends them
  south to Playas de Tijuana instead.
- **Five day transport outlook** from the CDIP MOP nearshore wave model.
- **Tijuana River discharge** at the international boundary, with a 72 hour trend.
- **Official county beach status** for every south county station, which is the
  authoritative call on whether to swim.
- Tide, wind, and the observation time of every feed.

## Model ladder

Two estimates of longshore transport are implemented, and the app prefers the
better one:

1. `src/lib/model/transport.ts` uses the alongshore radiation stress that the
   **CDIP MOP** model already computes at a 10 m depth site off the Imperial
   Beach pier. MOP transforms the offshore buoy spectrum to the site including
   sheltering by Point Loma and the Coronado Islands, so refraction and blocking
   are handled by a real wave model. Speed comes from the Komar and Inman (1970)
   relation.
2. `src/lib/model/longshore.ts` is the fallback when MOP is unavailable. It
   integrates the deep-water directional spectrum from the Point Loma South buoy
   into a radiation stress, refracts an energy-equivalent angle to breaking with
   Snell's law, and applies the same speed relation. No sheltering, so it can
   disagree with the nearshore model, and it says so in the UI.

Both are labelled **heuristic** in the interface. Neither is a surfzone model:
there is no beach profile, wind stress, tide, or bar. The next rung would be a
Thornton and Guza style 1D longshore current model over a real cross-shore
profile, then a 2D nearshore model. See the notes in each module.

**The app never tells anyone whether it is safe to swim.** County status is
presented as the authority; the model output is context.

## Data sources

| Feed | Source | Cadence |
| --- | --- | --- |
| Surface currents | NOAA CoastWatch ERDDAP mirror of SCCOOS HF radar, 1 km | hourly |
| Nearshore waves | CDIP MOP alongshore model, site D0050 | hourly, 5 day forecast |
| Offshore waves | CDIP buoy 191, Point Loma South | ~30 min |
| River discharge | IBWC Aquarius gauge 11013300 | 15 min, ingested hourly |
| Beach status | San Diego County DEH, via the sdbeachinfo app | near-daily |
| Tides | NOAA CO-OPS station 9410170 | predictions |
| Wind | NWS gridpoint SGX 57,8 | hourly |

Every feed is fetched independently. One failing source degrades its own card
rather than the page, and the failure reason is shown. Each feed has a 15-second
deadline covering all of its requests and response bodies. Conditions are loaded
at request time rather than during the production build. Open dashboards refresh
every 15 minutes, on returning to an overdue tab, or with the Refresh button;
upstream responses still use their individual cache intervals.

## Exceedance model

`model/` holds the third rung: a per-station statistical model trained on
sixteen years of county bacteria samples joined to the same drivers the site
shows live. It reaches a mean ROC AUC of 0.840 against 0.671 for a rain-only
baseline, on chronologically held-out data.

Its driver attribution recovers the physical story independently. At the
Tijuana Estuary mouth river discharge carries 71% of the predictive signal; by
Coronado North Beach the river signal has vanished and rain and waves carry it
instead. See `model/README.md`.

The model is offline only. It is not wired into the site and does not serve
live predictions.

## Development

```
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests for every parser and model
npm run typecheck
npm run lint
npm run build
```

To check the production app, run `npm run build` followed by `npm start` and open
`http://localhost:3000`. Stop an existing development server first, or use
`npm start -- --port 3001` and open that port.

Check that the coastline and source labels load, beach markers open their
details, and the Refresh button completes. Inspect `/api/conditions` for each
feed's `ok` flag and error message. A provider outage can leave a card unavailable
even when the build and tests pass; other cards and the map should remain usable.
Current animation requires a successful radar response with observations in this
region. Missing grid cells are JSON `null` and never animated as observed water.

The automated tests run offline and cover parsers, transport models, particle
movement, JSON round trips, and isolation of failed or stalled feeds. They do not
verify live provider availability or browser rendering.

### MapLibre worker

MapLibre 6 derives its web worker URL from `import.meta.url` and silently gives
up when the bundler does not expose an `http(s)` URL there, which Turbopack does
not. The result is a map whose tiles sit in the `loading` state forever with no
error raised. `scripts/copy-maplibre-worker.mjs` copies the worker and its
shared chunk into `public/maplibre/`, and the map calls `setWorkerUrl()` with
that same-origin path. The script runs automatically before `dev` and `build`.

## Layout

```
src/lib/sources/    one module per upstream feed, each with a pure parser
src/lib/model/      longshore transport estimates and the forecast outlook
src/lib/conditions  fans out to every source, never throws
src/components/     map and panels, presentation only
```

Parsers are pure functions over captured fixtures in `src/lib/__fixtures__`, so
the tests run without network access.
