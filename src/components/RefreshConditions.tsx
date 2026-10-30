"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

const REFRESH_MS = 15 * 60 * 1000;

export default function RefreshConditions() {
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
    <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-400">
      <span aria-live="polite">{pending ? "Updating conditions…" : "Refreshes every 15 minutes"}</span>
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(() => router.refresh())}
        className="rounded border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-50"
      >
        Refresh
      </button>
    </div>
  );
}
