import { NextRequest, NextResponse } from "next/server";
import { loadPublicDashboard } from "@/lib/data";
import { isValidMonthKey } from "@/lib/dates";

export async function GET(req: NextRequest) {
  const monthParam = req.nextUrl.searchParams.get("month") || undefined;
  if (monthParam && !isValidMonthKey(monthParam)) {
    return NextResponse.json(
      { ok: false, error: "Invalid month format. Use YYYY-MM." },
      { status: 400 },
    );
  }

  const data = await loadPublicDashboard(monthParam);
  const payload = data.savedOverview?.summary_json ?? data.liveOverview;
  const wantsDownload = req.nextUrl.searchParams.get("download") === "1";

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(wantsDownload
        ? {
            "Content-Disposition": `attachment; filename="glenn-drills-${payload.month}.json"`,
          }
        : {}),
    },
  });
}
