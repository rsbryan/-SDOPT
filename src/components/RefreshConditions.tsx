"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatLocalTime } from "@/lib/format";

const REFRESH_MS = 15 * 60 * 1000;

export default function RefreshConditions({ fetchedAt }: { fetchedAt: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let lastRefresh = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastRefresh < REFRESH_MS) return;
      lastRefresh = Date.now();
      startTransition(() => router.refresh());
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  return (
    <div className="flex shrink-0 items-center gap-3 whitespace-nowrap text-xs text-fog">
      <span aria-live="polite" className="num">
        {pending ? "Updating…" : `Updated ${formatLocalTime(fetchedAt)}`}
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(() => router.refresh())}
        className="rounded-[4px] border border-hair px-2.5 py-1 text-mist hover:border-mist hover:text-ink focus-visible:outline-2 focus-visible:outline-seaglass disabled:opacity-50"
      >
        Refresh
      </button>
    </div>
  );
}
