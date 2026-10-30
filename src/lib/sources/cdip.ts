import { CDIP_STATION_ID, UPSTREAM_USER_AGENT } from "@/lib/config";

/**
 * CDIP "justdar" plain-text spectral product for a directional wave buoy.
 * Example: https://cdip.ucsd.edu/data_access/justdar.cdip?191+sp
 */
const JUSTDAR_BASE = "https://cdip.ucsd.edu/data_access/justdar.cdip";

export interface SpectralBand {
  /** Hz */
  freq: number;
  /** Hz */
  bandwidth: number;
  /** m^2/Hz */
  energy: number;
  /** Mean direction waves come FROM, degrees true. */
  meanDir: number;
  a1: number;
  b1: number;
  a2: number;
  b2: number;
}

export interface WaveSpectrum {
  stationId: string;
  stationName: string;
  /** ISO timestamp of the analysis (UTC). */
  time: string;
  /** Significant wave height, m. */
  hs: number;
  /** Peak period, s. */
  tp: number;
  /** Peak direction waves come from, degrees true. */
  dp: number;
  /** Average period, s. */
  ta: number;
  depthM: number | null;
  bands: SpectralBand[];
  source: { url: string };
}

export function buildJustdarUrl(stationId: string = CDIP_STATION_ID): string {
  return `${JUSTDAR_BASE}?${stationId}+sp`;
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, "");
}

function matchNumber(text: string, re: RegExp, label: string): number {
  const m = text.match(re);
  if (!m) throw new Error(`CDIP justdar: missing ${label}`);
  const n = Number(m[1]);
  if (!Number.isFinite(n)) throw new Error(`CDIP justdar: bad ${label}`);
  return n;
}

/** Parse "2026 09/09 0042" into an ISO UTC timestamp. */
export function parseAnalyzedTime(text: string): string {
  const m = text.match(/Analyzed\(UTC\):\s*(\d{4})\s+(\d{2})\/(\d{2})\s+(\d{2})(\d{2})/);
  if (!m) throw new Error("CDIP justdar: missing Analyzed(UTC)");
  const [, y, mo, d, h, mi] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:00Z`;
}

export function parseJustdar(raw: string, stationId: string, url: string): WaveSpectrum {
  const text = stripHtml(raw);
  if (text.trim().length === 0) {
    throw new Error(`CDIP station ${stationId} returned no data (offline?)`);
  }
  const nameMatch = text.match(/Station Name:\s*(.+?)\s{2,}/);
  const stationName = nameMatch ? nameMatch[1].trim() : `CDIP ${stationId}`;

  const hs = matchNumber(text, /Hs\(m\):\s*([\d.]+)/, "Hs");
  const tp = matchNumber(text, /Tp\(s\):\s*([\d.]+)/, "Tp");
  const dp = matchNumber(text, /Dp\(deg\):\s*([\d.]+)/, "Dp");
  const ta = matchNumber(text, /Ta\(s\):\s*([\d.]+)/, "Ta");
  const depthMatch = text.match(/Water Depth\(m\):\s*([\d.]+)/);
  const depthM = depthMatch ? Number(depthMatch[1]) : null;

  const bands: SpectralBand[] = [];
  for (const line of text.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 8) continue;
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) continue;
    const [freq, bandwidth, energy, meanDir, a1, b1, a2, b2] = nums;
    bands.push({ freq, bandwidth, energy, meanDir, a1, b1, a2, b2 });
  }
  if (bands.length === 0) throw new Error("CDIP justdar: no spectral bands parsed");

  return {
    stationId,
    stationName,
    time: parseAnalyzedTime(text),
    hs,
    tp,
    dp,
    ta,
    depthM,
    bands,
    source: { url },
  };
}

export async function fetchWaveSpectrum(
  stationId: string = CDIP_STATION_ID,
  signal?: AbortSignal,
): Promise<WaveSpectrum> {
  const url = buildJustdarUrl(stationId);
  const res = await fetch(url, {
    signal,
    headers: { "User-Agent": UPSTREAM_USER_AGENT },
    next: { revalidate: 1800 },
  });
  if (!res.ok) throw new Error(`CDIP ${stationId} responded ${res.status}`);
  return parseJustdar(await res.text(), stationId, url);
}
