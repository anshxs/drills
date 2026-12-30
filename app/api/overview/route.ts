import { NextRequest, NextResponse } from "next/server";
import { loadPublicDashboard } from "@/lib/data";

export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get("month") || undefined;
  const data = await loadPublicDashboard(month);
  return NextResponse.json(
    { ok: true, ...data },
    { headers: { "Cache-Control": "no-store" } },
  );
}
