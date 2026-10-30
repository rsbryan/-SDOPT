import { afterEach, describe, expect, it, vi } from "vitest";
import { withFeedTimeout } from "@/lib/timeout";

afterEach(() => vi.useRealTimers());

describe("feed deadlines", () => {
  it("aborts a hung feed and returns a readable error", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const result = withFeedTimeout("River", (s) => {
      signal = s;
      return new Promise(() => {});
    }, 100);
    const assertion = expect(result).rejects.toThrow("River timed out after 0.1 seconds");
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timer after success or a synchronous failure", async () => {
    vi.useFakeTimers();
    await expect(withFeedTimeout("Tides", async () => 42)).resolves.toBe(42);
    await expect(withFeedTimeout("Tides", () => { throw new Error("Bad response"); })).rejects.toThrow("Bad response");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels outstanding sibling requests when a provider fails early", async () => {
    let signal: AbortSignal | undefined;
    await expect(withFeedTimeout("County", async (s) => {
      signal = s;
      await Promise.all([Promise.reject(new Error("HTTP 503")), new Promise(() => {})]);
    })).rejects.toThrow("HTTP 503");
    expect(signal?.aborted).toBe(true);
  });
});
