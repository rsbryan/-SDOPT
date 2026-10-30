"use client";

import dynamic from "next/dynamic";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import type { BeachStation } from "@/lib/sources/beaches";

const CurrentsMap = dynamic(() => import("@/components/CurrentsMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-slate-900" />,
});

interface Props {
  grid: CurrentGrid | null;
  stations: BeachStation[];
}

export default function MapPanel(props: Props) {
  return <CurrentsMap {...props} />;
}
