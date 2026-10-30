"use client";

import dynamic from "next/dynamic";
import type { CurrentGrid } from "@/lib/sources/hfradar";
import type { BeachStation } from "@/lib/sources/beaches";
import type { Transport } from "@/lib/model/exposure";

const CurrentsMap = dynamic(() => import("@/components/CurrentsMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-deep" />,
});

interface Props {
  grid: CurrentGrid | null;
  stations: BeachStation[];
  transport: Transport | null;
}

export default function MapPanel(props: Props) {
  return <CurrentsMap {...props} />;
}
