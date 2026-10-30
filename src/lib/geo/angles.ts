export const DEG = Math.PI / 180;

/** Wrap an angle in degrees to the range (-180, 180]. */
export function wrap180(deg: number): number {
  let a = ((deg + 180) % 360) - 180;
  if (a <= -180) a += 360;
  return a;
}

/** Wrap an angle in degrees to the range [0, 360). */
export function wrap360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Convert a "direction waves come from" bearing to a compass label. */
export function compassLabel(deg: number): string {
  const labels = [
    "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
  ];
  const idx = Math.round(wrap360(deg) / 22.5) % 16;
  return labels[idx];
}
