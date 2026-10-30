import { NextResponse } from "next/server";
import { getConditions } from "@/lib/conditions";

export const dynamic = "force-dynamic";

export async function GET() {
  const conditions = await getConditions();
  return NextResponse.json(conditions, {
    headers: { "Cache-Control": "no-store" },
  });
}
