const TZ = "America/Los_Angeles";
const M_TO_FT = 3.28084;
const MS_TO_KMH = 3.6;
const MS_TO_KT = 1.94384;

export function formatLocalTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatLocalDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatLocalDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

export function metresToFeet(m: number): number {
  return m * M_TO_FT;
}

export function msToKmh(ms: number): number {
  return ms * MS_TO_KMH;
}

export function msToKnots(ms: number): number {
  return ms * MS_TO_KT;
}
