export const FEED_TIMEOUT_MS = 15_000;

/** Bound the whole feed, including response bodies and multi-request providers. */
export async function withFeedTimeout<T>(
  label: string,
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs = FEED_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${label} timed out after ${timeoutMs / 1000} seconds`);
      reject(error);
      controller.abort(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => task(controller.signal)), deadline]);
  } finally {
    clearTimeout(timer!);
    // A provider may fan out requests; cancel siblings if one fails early.
    controller.abort();
  }
}
