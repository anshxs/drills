import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { cleanupApprovedExpiredUploads } from "@/lib/cleanup";

/**
 * Deletes images ONLY when BOTH conditions are true:
 *   1. `is_approved = true`
 *   2. `created_at <= now() - 24 hours`
 *
 * Trigger manually from /admin, or via cron with `Authorization: Bearer $CRON_SECRET`.
 */
export async function POST(req: NextRequest) {
  const adminSession = await getAdminSession();
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const authHeader = req.headers.get("authorization") || "";
  const validCron = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!adminSession && !validCron) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }

  const result = await cleanupApprovedExpiredUploads(true);
  if (result.error) {
    return NextResponse.json(
      { ok: false, ...result },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, ...result });
}
