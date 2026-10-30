import { afterEach, expect, it, vi } from "vitest";
import { getConditions } from "@/lib/conditions";
import { FEED_TIMEOUT_MS } from "@/lib/timeout";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps a working feed when another response body hangs and other providers fail", async () => {
  vi.useFakeTimers();
  let currentSignal: AbortSignal | undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes("griddap")) {
      currentSignal = init.signal ?? undefined;
      // Headers arrived, but the response body never completes.
      return { ok: true, json: () => new Promise(() => {}) };
    }
    if (url.includes("tidesandcurrents")) {
      return Response.json({ predictions: [{ t: "2026-10-07 12:00", v: "1.2", type: "H" }] });
    }
    return new Response("Unavailable", { status: 503 });
  }));
  const pending = getConditions();
  await vi.advanceTimersByTimeAsync(FEED_TIMEOUT_MS);
  const conditions = await pending;
  expect(conditions.tides.ok).toBe(true);
  expect(conditions.currents).toEqual({ ok: false, error: "Surface currents timed out after 15 seconds" });
  expect(currentSignal?.aborted).toBe(true);
  for (const key of ["waves", "wind", "beaches", "river", "outlook"] as const) {
    expect(conditions[key].ok).toBe(false);
  }
  expect(vi.getTimerCount()).toBe(0);
});
