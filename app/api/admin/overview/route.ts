import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/auth";
import { cleanupApprovedExpiredUploads } from "@/lib/cleanup";
import { computeFinanceTotals, computeMonthlySummaryJson } from "@/lib/data";
import { getCurrentMonthIst, isValidMonthKey } from "@/lib/dates";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";
import {
  DEFAULT_TEAM_SETTINGS,
  type DrillDailyArchive,
  type DrillUpload,
  type MonthlyOverviewRecord,
  type PrivatePlayer,
  type TeamSettings,
  type TeamTransaction,
} from "@/lib/types";

const ApproveOverviewSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  target_days: z.number().int().min(1).max(31),
  approved: z.boolean(),
  approved_by: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(500).optional(),
  players: z.array(
    z.object({
      player_id: z.string().uuid(),
      did_drills: z.boolean(),
      note: z.string().trim().max(240).optional(),
    }),
  ),
});

export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!hasSecretKey()) {
    return NextResponse.json(
      {
        ok: false,
        authenticated: true,
        error: "Add SUPABASE_SECRET_KEY to .env to manage roster & approvals.",
      },
      { status: 503 },
    );
  }

  // Sweep approved images older than 24h on admin load
  const cleanup = await cleanupApprovedExpiredUploads(false);

  const rawMonth = req.nextUrl.searchParams.get("month") || "";
  const month = isValidMonthKey(rawMonth) ? rawMonth : getCurrentMonthIst();
  const sb = getServerSupabase();

  const [settingsRes, playersRes, uploadsRes, archiveRes, savedRes, tasksRes, txnsRes] =
    await Promise.all([
      sb.from("team_settings").select("*").eq("id", 1).maybeSingle(),
      sb
        .from("players")
        .select(
          "id, slot_number, slug, name, ign, role, uid, phone, email, address, avatar_url, bio, is_active, created_at, updated_at",
        )
        .order("slot_number", { ascending: true }),
      sb
        .from("drill_uploads")
        .select("*")
        .eq("month_key", month)
        .order("created_at", { ascending: false })
        .limit(500),
      sb
        .from("drill_daily_archive")
        .select("*")
        .eq("month_key", month),
      sb
        .from("monthly_overviews")
        .select("*")
        .eq("month_key", month)
        .maybeSingle(),
      sb
        .from("drill_tasks")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      sb
        .from("team_transactions")
        .select("*")
        .order("txn_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

  const err =
    settingsRes.error || playersRes.error || uploadsRes.error || savedRes.error;
  if (err) {
    return NextResponse.json(
      { ok: false, error: err.message },
      { status: 500 },
    );
  }

  const settings = (settingsRes.data || DEFAULT_TEAM_SETTINGS) as TeamSettings;
  const players = (playersRes.data || []) as PrivatePlayer[];
  const activePlayers = players.filter((p) => p.is_active);
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const uploads = ((uploadsRes.data || []) as DrillUpload[]).map((u) => ({
    ...u,
    player: playerMap.get(u.player_id) || null,
  }));
  const archives = archiveRes.error
    ? []
    : ((archiveRes.data || []) as DrillDailyArchive[]);
  const savedOverview = (savedRes.data || null) as MonthlyOverviewRecord | null;
  const liveOverview = computeMonthlySummaryJson({
    month,
    settings,
    players: activePlayers,
    uploads,
    archives,
    existingSaved: savedOverview,
  });

  const transactions = txnsRes.error
    ? []
    : ((txnsRes.data || []) as TeamTransaction[]).map((t) => ({
        ...t,
        amount: Number(t.amount || 0),
        player: t.player_id ? playerMap.get(t.player_id) || null : null,
      }));

  return NextResponse.json(
    {
      ok: true,
      authenticated: true,
      month,
      settings,
      players,
      tasks: tasksRes.error ? [] : tasksRes.data || [],
      tasksTableReady: !tasksRes.error,
      transactions,
      financeTotals: computeFinanceTotals(transactions),
      transactionsTableReady: !txnsRes.error,
      uploads,
      archives,
      liveOverview,
      savedOverview,
      cleanup,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Admin login required." },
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

  const parsed = ApproveOverviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid payload." },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const sb = getServerSupabase();
  const nowIso = new Date().toISOString();
  const approvedBy = payload.approved ? payload.approved_by || "Glenn Coach" : null;
  const approvedAt = payload.approved ? nowIso : null;

  // When approving the month, also mark all active uploads in this month as approved
  // so any upload that is (>= 24h old AND approved) gets cleaned up automatically!
  if (payload.approved) {
    await sb
      .from("drill_uploads")
      .update({
        is_approved: true,
        approved_at: nowIso,
        approved_by: approvedBy,
      })
      .eq("month_key", payload.month)
      .eq("is_approved", false);
  }

  const [settingsRes, playersRes, uploadsRes, archiveRes] = await Promise.all([
    sb.from("team_settings").select("*").eq("id", 1).maybeSingle(),
    sb
      .from("players")
      .select(
        "id, slot_number, slug, name, ign, role, uid, avatar_url, bio, is_active",
      )
      .eq("is_active", true)
      .order("slot_number", { ascending: true }),
    sb
      .from("drill_uploads")
      .select("*")
      .eq("month_key", payload.month)
      .order("created_at", { ascending: false })
      .limit(500),
    sb
      .from("drill_daily_archive")
      .select("*")
      .eq("month_key", payload.month),
  ]);

  const settings = (settingsRes.data || DEFAULT_TEAM_SETTINGS) as TeamSettings;
  const players = (playersRes.data || []) as PrivatePlayer[];
  const uploads = (uploadsRes.data || []) as DrillUpload[];
  const archives = archiveRes.error
    ? []
    : ((archiveRes.data || []) as DrillDailyArchive[]);

  const overrides: Record<string, { did_drills?: boolean; note?: string }> = {};
  for (const row of payload.players) {
    overrides[row.player_id] = {
      did_drills: row.did_drills,
      note: row.note ?? "",
    };
  }

  const summaryJson = computeMonthlySummaryJson({
    month: payload.month,
    settings,
    players,
    uploads,
    archives,
    overrides,
    targetDaysOverride: payload.target_days,
    approved: payload.approved,
    approvedBy,
    approvedAt,
    notes: payload.notes ?? "",
  });

  const { data: saved, error } = await sb
    .from("monthly_overviews")
    .upsert(
      {
        month_key: payload.month,
        target_days: payload.target_days,
        approved: payload.approved,
        approved_by: approvedBy,
        approved_at: approvedAt,
        notes: payload.notes ?? "",
        summary_json: summaryJson,
      },
      { onConflict: "month_key" },
    )
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: 500 },
    );
  }

  // Immediately delete any approved uploads that are already >= 24h old
  const cleanup = payload.approved
    ? await cleanupApprovedExpiredUploads(true)
    : { deletedCount: 0, storageRemovedCount: 0 };

  return NextResponse.json({ ok: true, savedOverview: saved, cleanup });
}
