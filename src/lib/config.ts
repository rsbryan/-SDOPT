/**
 * Static configuration for the San Diego / Tijuana coastal pollution tracker.
 * Coordinates are WGS84 [lon, lat].
 */

export const REGION_BBOX = {
  minLat: 32.4,
  maxLat: 33.05,
  minLon: -117.65,
  maxLon: -117.05,
} as const;

/**
 * Extent of the ocean current field the map animates: the Southern California
 * Bight from south of Ensenada to north of Santa Catalina Island.
 */
export const OCEAN_FIELD_BBOX = {
  minLat: 31.4,
  maxLat: 34.1,
  minLon: -119.4,
  maxLon: -116.6,
} as const;

/** The part of the field, around San Diego, fetched at the ocean model's full resolution. */
export const OCEAN_DETAIL_BBOX = {
  minLat: 32.1,
  maxLat: 33.15,
  minLon: -118.2,
  maxLon: -117.0,
} as const;

/**
 * Initial view: the whole Silver Strand cell with open ocean to the west, where
 * the radar currents are. Fitting bounds rather than a fixed zoom keeps the
 * coast on screen on a narrow phone map as well as a wide desktop one.
 */
export const MAP_BOUNDS: [[number, number], [number, number]] = [
  [-117.4, 32.43],
  [-117.07, 32.71],
];

/** Direction (degrees true) that the beach faces, i.e. the outward shore normal. */
export const SHORE_NORMAL_DEG = 267;

export const CDIP_STATION_ID = "191";
export const CDIP_STATION_NAME = "Point Loma South";

export const NOAA_TIDE_STATION = "9410170";
export const NWS_HOURLY_FORECAST_URL =
  "https://api.weather.gov/gridpoints/SGX/57,8/forecast/hourly";

export interface PollutionSource {
  id: string;
  name: string;
  lon: number;
  lat: number;
  description: string;
}

export const POLLUTION_SOURCES: PollutionSource[] = [
  {
    id: "tj-river",
    name: "Tijuana River mouth",
    lon: -117.128,
    lat: 32.553,
    description:
      "Raw sewage and stormwater. Dominant source in wet weather; chronic dry-weather flow in recent years.",
  },
  {
    id: "punta-bandera",
    name: "Punta Bandera (SAB plant)",
    lon: -117.102,
    lat: 32.446,
    description:
      "San Antonio de los Buenos treatment plant discharges at the shoreline about 6 miles south of the border. Main summer source for Imperial Beach.",
  },
  {
    id: "sbo-outfall",
    name: "South Bay Ocean Outfall",
    lon: -117.19,
    lat: 32.53,
    description:
      "Treated IBWC effluent discharged about 3.5 miles offshore at roughly 100 ft depth. Minor factor in beach closures.",
  },
];

/** HTTP user agent sent to upstream data providers. NWS requires one. */
export const UPSTREAM_USER_AGENT =
  process.env.UPSTREAM_USER_AGENT ?? "sdopt (https://github.com/sdopt)";
