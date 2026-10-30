import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseJustdar } from "@/lib/sources/cdip";

const raw = readFileSync(path.join(__dirname, "../__fixtures__/cdip191_sp.txt"), "utf8");

describe("parseJustdar", () => {
  it("extracts bulk parameters and station metadata", () => {
    const s = parseJustdar(raw, "191", "test");
    expect(s.stationName).toBe("POINT LOMA SOUTH, CA");
    expect(s.hs).toBeCloseTo(1.32);
    expect(s.tp).toBeCloseTo(14.29);
    expect(s.dp).toBe(188);
    expect(s.ta).toBeCloseTo(6.42);
    expect(s.depthM).toBe(1050);
    expect(s.time).toBe("2026-09-09T00:46:00Z");
  });

  it("parses every spectral band", () => {
    const s = parseJustdar(raw, "191", "test");
    expect(s.bands.length).toBe(64);
    expect(s.bands[0]).toMatchObject({ freq: 0.025, bandwidth: 0.005, meanDir: 253 });
    expect(s.bands[s.bands.length - 1].freq).toBeCloseTo(0.58);
    const m0 = s.bands.reduce((acc, b) => acc + b.energy * b.bandwidth, 0);
    expect(4 * Math.sqrt(m0)).toBeCloseTo(s.hs, 0);
  });

  it("throws on an empty (offline station) response", () => {
    expect(() => parseJustdar("<pre></pre>", "155", "t")).toThrow(/offline/);
  });
});
