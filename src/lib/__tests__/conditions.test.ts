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

it("retries a failed set after seconds instead of holding it for minutes", async () => {
  vi.useFakeTimers();
  vi.resetModules();
  const fetchMock = vi.fn(async () => {
    throw new TypeError("fetch failed");
  });
  vi.stubGlobal("fetch", fetchMock);
  const { getRecentConditions } = await import("@/lib/conditions");

  const first = await getRecentConditions();
  expect(first.tides).toEqual({ ok: false, error: "fetch failed" });
  const callsForOneSet = fetchMock.mock.calls.length;

  await vi.advanceTimersByTimeAsync(5_000);
  expect(await getRecentConditions()).toBe(first);
  expect(fetchMock.mock.calls.length).toBe(callsForOneSet);

  await vi.advanceTimersByTimeAsync(15_000);
  expect(await getRecentConditions()).not.toBe(first);
  expect(fetchMock.mock.calls.length).toBe(2 * callsForOneSet);
});
