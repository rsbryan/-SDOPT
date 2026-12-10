"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

const HOUR_MS = 3600 * 1000;
const TZ = "America/Los_Angeles";
const STEP_HOURS = 3;

interface Props {
  /** First and last hour the ocean model holds, ms since the epoch. */
  firstMs: number;
  lastMs: number;
  /** The moment being shown. */
  timeMs: number;
  live: boolean;
  nowMs: number;
  /** Timestamps of the data on the map, for the "as of" line. */
  modelTime: string;
  radarTime: string | null;
}

function label(ms: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric" }).format(new Date(ms));
}

function edge(ms: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", hour: "numeric" }).format(new Date(ms));
}

function clock(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/**
 * Scrubs the map through the ocean model's hours, past and forecast. The
 * chosen hour lives in the URL, so a view can be linked and the server does
 * the composing.
 */
export default function TimeBar({ firstMs, lastMs, timeMs, live, nowMs, modelTime, radarTime }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const nowHour = Math.round(nowMs / HOUR_MS) * HOUR_MS;
  const shownHour = live ? nowHour : timeMs;
  // While dragging, the label follows the thumb; the map follows on release.
  const [dragHour, setDragHour] = useState<number | null>(null);
  const hour = dragHour ?? shownHour;

  const go = (target: number) => {
    const clamped = Math.max(firstMs, Math.min(lastMs, target));
    setDragHour(null);
    if (clamped === shownHour) return;
    const url = clamped === nowHour ? "/" : `/?t=${new Date(clamped).toISOString().slice(0, 13)}:00Z`;
    startTransition(() => router.push(url, { scroll: false }));
  };

  const tense = hour === nowHour ? "now" : hour < nowHour ? "past" : "forecast";
  const button =
    "rounded-[4px] border border-hair px-2 py-1 text-mist hover:border-mist hover:text-ink focus-visible:outline-2 focus-visible:outline-seaglass disabled:opacity-40";

  return (
    <div className="absolute left-1/2 top-3 z-[5] w-[min(30rem,calc(100%-7rem))] -translate-x-1/2 rounded-md border border-hair bg-abyss/85 px-3 py-2 text-xs text-mist backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 truncate" aria-live="polite">
          <span className="display text-[15px] text-ink">{label(hour)}</span>
          <span className={`num ml-2 uppercase tracking-[0.06em] ${tense === "now" ? "text-seaglass" : "text-plume"}`}>
            {pending ? "loading" : tense}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" className={button} disabled={hour <= firstMs} onClick={() => go(hour - STEP_HOURS * HOUR_MS)} aria-label={`Back ${STEP_HOURS} hours`}>
            &minus;{STEP_HOURS}h
          </button>
          <button type="button" className={button} disabled={hour >= lastMs} onClick={() => go(hour + STEP_HOURS * HOUR_MS)} aria-label={`Forward ${STEP_HOURS} hours`}>
            +{STEP_HOURS}h
          </button>
          <button type="button" className={button} disabled={live && dragHour === null} onClick={() => go(nowHour)}>
            Now
          </button>
        </div>
      </div>
      <input
        type="range"
        className="time-range mt-2 block w-full"
        min={firstMs}
        max={lastMs}
        step={HOUR_MS}
        value={hour}
        aria-label="Hour shown on the map"
        aria-valuetext={`${label(hour)}, ${tense}`}
        onChange={(e) => setDragHour(Number(e.target.value))}
        onPointerUp={(e) => go(Number(e.currentTarget.value))}
        onKeyUp={(e) => go(Number(e.currentTarget.value))}
        onBlur={() => setDragHour(null)}
      />
      <div className="num mt-1 flex justify-between gap-2 text-[10px] text-fog">
        <span className="shrink-0">{edge(firstMs)}</span>
        <span className="truncate text-center">
          {live
            ? `model ${clock(modelTime)}${radarTime ? ` · radar ${clock(radarTime)}` : ""}`
            : "modelled hour; beach status is today's"}
        </span>
        <span className="shrink-0">{edge(lastMs)}</span>
      </div>
    </div>
  );
}
