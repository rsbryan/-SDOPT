import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildRiverUrl, cmsToCfs, parseRiverCsv } from "@/lib/sources/river";

const csv = readFileSync(path.join(__dirname, "../__fixtures__/ibwc_discharge.csv"), "utf8");

describe("IBWC river export", () => {
  it("parses samples and ignores the disclaimer paragraph", () => {
    const r = parseRiverCsv(csv, "t");
    expect(r.samples.length).toBeGreaterThan(10);
    expect(r.samples[0]).toEqual({ time: "2026-09-01T00:00:00Z", cms: 0.43 });
    expect(r.latest.cms).toBe(0.02);
    expect(r.latest.time).toBe("2026-09-08T16:00:00Z");
    expect(r.mean24hCms).toBeGreaterThan(0);
  });

  it("fails loudly on an empty export", () => {
    expect(() => parseRiverCsv("", "t")).toThrow(/header/);
  });

  it("builds a 72h UTC window", () => {
    const url = new URL(buildRiverUrl(new Date("2026-09-09T06:00:00Z")));
    expect(url.searchParams.get("StartTime")).toBe("2026-09-06T06:00:00");
    expect(url.searchParams.get("Timezone")).toBe("0");
    expect(url.searchParams.get("DataSet")).toBe("Discharge.Telemetry@11013300");
  });

  it("converts to cfs", () => {
    expect(cmsToCfs(1)).toBeCloseTo(35.31, 1);
  });
});
