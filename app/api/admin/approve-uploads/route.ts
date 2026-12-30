import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/auth";
import { cleanupApprovedExpiredUploads } from "@/lib/cleanup";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";

const ApproveUploadsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200).optional(),
  drillDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  approved: z.boolean().default(true),
  approvedBy: z.string().trim().max(60).optional(),
});

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }
  if (!hasSecretKey()) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SECRET_KEY not configured." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const parsed = ApproveUploadsSchema.safeParse(body);
  if (!parsed.success || (!parsed.data.ids && !parsed.data.drillDate && !parsed.data.monthKey)) {
    return NextResponse.json(
      { ok: false, error: "Provide ids, drillDate, or monthKey to approve." },
      { status: 400 },
    );
  }

  const sb = getServerSupabase();
  const nowIso = new Date().toISOString();
  const update = parsed.data.approved
    ? {
        is_approved: true,
        approved_at: nowIso,
        approved_by: parsed.data.approvedBy || "Glenn Coach",
      }
    : {
        is_approved: false,
        approved_at: null,
        approved_by: null,
      };

  let query = sb.from("drill_uploads").update(update);
  if (parsed.data.ids) query = query.in("id", parsed.data.ids);
  else if (parsed.data.drillDate) query = query.eq("drill_date", parsed.data.drillDate);
  else if (parsed.data.monthKey) query = query.eq("month_key", parsed.data.monthKey);

  const { data: updated, error } = await query.select("id");
  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 },
    );
  }

  // Immediately delete any approved upload that is already >= 24h old
  const cleanup = parsed.data.approved
    ? await cleanupApprovedExpiredUploads(true)
    : { deletedCount: 0, storageRemovedCount: 0 };

  return NextResponse.json({
    ok: true,
    updatedCount: updated?.length ?? 0,
    cleanup,
  });
}
