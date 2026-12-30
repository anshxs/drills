import { cleanupApprovedExpiredUploads } from "./cleanup";
import { getPublicSupabase, getServerSupabase, hasSecretKey, isSupabaseConfigured } from "./supabase";
import {
  formatMonthLabel,
  getCurrentMonthIst,
  getTodayIst,
  isValidMonthKey,
} from "./dates";
import {
  DEFAULT_TEAM_SETTINGS,
  type CalendarDayEntry,
  type DrillDailyArchive,
  type DrillUpload,
  type FinanceTotals,
  type MonthlyOverviewRecord,
  type MonthlyPlayerSummary,
  type MonthlySummaryJson,
  type PublicPlayer,
  type ScrimsReportDay,
  type TeamSettings,
  type TeamTransaction,
} from "./types";

export interface PublicDashboardData {
  configured: boolean;
  setupError: string | null;
  month: string;
  today: string;
  settings: TeamSettings;
  players: PublicPlayer[];
  /** Only current day's active screenshots for the minimal Home view. */
  todayUploads: DrillUpload[];
  todayUploadsByPlayer: Record<string, number>;
  /** Per-day 5-slot drill attendance map (active + archived) for the calendar. */
  calendarDays: Record<string, CalendarDayEntry>;
  /** Aggregate team finance totals only (distributed transactions stay admin-only). */
  financeTotals: FinanceTotals;
  /** Daywise grouped scrims transactions (title + type + amount + date only, no notes/player IDs). */
  scrimsReportDays: ScrimsReportDay[];
  liveOverview: MonthlySummaryJson;
  savedOverview: MonthlyOverviewRecord | null;
}

export function buildScrimsReportDays(
  transactions: Array<
    Pick<TeamTransaction, "id" | "txn_type" | "category" | "amount" | "title" | "txn_date">
  >,
): ScrimsReportDay[] {
  const byDate = new Map<string, ScrimsReportDay>();
  for (const t of transactions) {
    if (t.category !== "scrims") continue;
    const amt = Number(t.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    let day = byDate.get(t.txn_date);
    if (!day) {
      day = { date: t.txn_date, total: 0, profit: 0, expense: 0, items: [] };
      byDate.set(t.txn_date, day);
    }
    if (t.txn_type === "profit") day.profit += amt;
    else day.expense += amt;
    day.items.push({
      id: t.id,
      txn_type: t.txn_type,
      amount: amt,
      title: t.title,
      txn_date: t.txn_date,
    });
  }
  return Array.from(byDate.values())
    .map((d) => ({
      ...d,
      profit: Number(d.profit.toFixed(2)),
      expense: Number(d.expense.toFixed(2)),
      total: Number((d.profit - d.expense).toFixed(2)),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function computeFinanceTotals(
  transactions: TeamTransaction[],
): FinanceTotals {
  let totalProfit = 0;
  let totalExpense = 0;
  let scrimsProfit = 0;
  let scrimsExpense = 0;
  let distributedExpense = 0;
  let distributedProfit = 0;

  for (const t of transactions) {
    const amt = Number(t.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    if (t.txn_type === "profit") {
      totalProfit += amt;
      if (t.category === "scrims") scrimsProfit += amt;
      else distributedProfit += amt;
    } else {
      totalExpense += amt;
      if (t.category === "scrims") scrimsExpense += amt;
      else distributedExpense += amt;
    }
  }

  return {
    total: Number((totalProfit - totalExpense).toFixed(2)),
    scrims: Number((scrimsProfit - scrimsExpense).toFixed(2)),
    distributed: Number((distributedExpense - distributedProfit).toFixed(2)),
    total_profit: Number(totalProfit.toFixed(2)),
    total_expense: Number(totalExpense.toFixed(2)),
    count: transactions.length,
  };
}

function buildCalendarDays(params: {
  month: string;
  players: PublicPlayer[];
  uploads: DrillUpload[];
  archives: DrillDailyArchive[];
}): Record<string, CalendarDayEntry> {
  const { month, players, uploads, archives } = params;
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return {};
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  // Map (date -> player_id -> count) combining active uploads + archived rows
  const counts = new Map<string, Map<string, number>>();
  const addCount = (date: string, playerId: string, delta: number) => {
    if (!counts.has(date)) counts.set(date, new Map());
    const inner = counts.get(date)!;
    inner.set(playerId, (inner.get(playerId) || 0) + delta);
  };

  for (const u of uploads) {
    addCount(u.drill_date, u.player_id, 1);
  }
  for (const a of archives) {
    const n = Number(a.images_count || 0);
    if (n > 0) addCount(a.drill_date, a.player_id, n);
  }

  const slotsTemplate =
    players.length > 0
      ? players.slice(0, 5)
      : Array.from({ length: 5 }, (_, i) => ({
          id: `empty-${i + 1}`,
          slot_number: i + 1,
          slug: `slot-${i + 1}`,
          name: `Player ${i + 1}`,
          ign: `Slot ${i + 1}`,
          role: "",
          uid: null,
          avatar_url: null,
          bio: null,
          is_active: true,
        }));

  const out: Record<string, CalendarDayEntry> = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${month}-${String(d).padStart(2, "0")}`;
    const byPlayer = counts.get(dateKey);
    const slots = slotsTemplate.map((p) => {
      const imagesCount = byPlayer?.get(p.id) || 0;
      return {
        slot_number: p.slot_number,
        player_id: p.id,
        ign: p.ign,
        name: p.name,
        images_count: imagesCount,
        did_drill: imagesCount > 0,
      };
    });
    const doneCount = slots.filter((s) => s.did_drill).length;
    const totalImages = slots.reduce((sum, s) => sum + s.images_count, 0);
    out[dateKey] = {
      date: dateKey,
      done_count: doneCount,
      missed_count: Math.max(0, slots.length - doneCount),
      total_images: totalImages,
      slots,
    };
  }
  return out;
}

export function computeMonthlySummaryJson(params: {
  month: string;
  settings: TeamSettings;
  players: PublicPlayer[];
  uploads: DrillUpload[];
  archives?: DrillDailyArchive[];
  existingSaved?: MonthlyOverviewRecord | null;
  overrides?: Record<string, { did_drills?: boolean; note?: string }>;
  targetDaysOverride?: number;
  approved?: boolean;
  approvedBy?: string | null;
  approvedAt?: string | null;
  notes?: string;
}): MonthlySummaryJson {
  const {
    month,
    settings,
    players,
    uploads,
    archives = [],
    existingSaved,
    overrides,
  } = params;

  const targetDays =
    params.targetDaysOverride ??
    existingSaved?.target_days ??
    settings.monthly_target_days ??
    25;

  const hashCounts = new Map<string, number>();
  for (const u of uploads) {
    if (u.sha256_hash) {
      hashCounts.set(u.sha256_hash, (hashCounts.get(u.sha256_hash) || 0) + 1);
    }
  }

  const savedPlayerMap = new Map<string, MonthlyPlayerSummary>();
  for (const sp of existingSaved?.summary_json?.players || []) {
    savedPlayerMap.set(sp.player_id, sp);
  }

  const teamDays = new Set<string>();
  let totalOrigBytes = 0;
  let totalOptBytes = 0;
  let totalImagesAll = 0;

  const playerSummaries: MonthlyPlayerSummary[] = players.map((player) => {
    const pUploads = uploads.filter((u) => u.player_id === player.id);
    const pArchives = archives.filter((a) => a.player_id === player.id);
    const daysSet = new Set<string>();
    let matched = 0;
    let mismatch = 0;
    let missing = 0;
    let dupes = 0;
    let imgCount = 0;

    for (const u of pUploads) {
      daysSet.add(u.drill_date);
      teamDays.add(u.drill_date);
      imgCount += 1;
      totalOrigBytes += Number(u.original_size_bytes || 0);
      totalOptBytes += Number(u.optimized_size_bytes || 0);
      if (u.date_match_status === "matched") matched += 1;
      else if (u.date_match_status === "mismatch") mismatch += 1;
      else missing += 1;
      if (u.sha256_hash && (hashCounts.get(u.sha256_hash) || 0) > 1) {
        dupes += 1;
      }
    }

    // Add archived stats from images purged after (approved + 24h)
    for (const a of pArchives) {
      if (Number(a.images_count || 0) > 0) {
        daysSet.add(a.drill_date);
        teamDays.add(a.drill_date);
      }
      imgCount += Number(a.images_count || 0);
      matched += Number(a.exif_matched_count || 0);
      mismatch += Number(a.exif_mismatch_count || 0);
      missing += Number(a.exif_missing_count || 0);
      dupes += Number(a.duplicate_count || 0);
      totalOrigBytes += Number(a.original_bytes || 0);
      totalOptBytes += Number(a.optimized_bytes || 0);
    }

    totalImagesAll += imgCount;
    const daysUploaded = daysSet.size;
    const completionPct =
      targetDays > 0
        ? Math.min(100, Math.round((daysUploaded / targetDays) * 100))
        : 0;

    const savedPrev = savedPlayerMap.get(player.id);
    const override = overrides?.[player.id];
    const didDrills =
      override?.did_drills !== undefined
        ? Boolean(override.did_drills)
        : savedPrev
          ? Boolean(savedPrev.did_drills)
          : daysUploaded >= targetDays;

    const note =
      override?.note !== undefined ? override.note : savedPrev?.note ?? "";

    const isApproved = params.approved ?? existingSaved?.approved ?? false;
    const status: "approved" | "missed" | "pending" = isApproved
      ? didDrills
        ? "approved"
        : "missed"
      : "pending";

    return {
      player_id: player.id,
      slot_number: player.slot_number,
      slug: player.slug,
      name: player.name,
      ign: player.ign,
      role: player.role,
      uid: player.uid,
      did_drills: didDrills,
      status,
      days_uploaded: daysUploaded,
      total_images: imgCount,
      exif_matched_images: matched,
      exif_mismatch_images: mismatch,
      exif_missing_images: missing,
      duplicate_images: dupes,
      completion_pct: completionPct,
      note,
    };
  });

  const playersDidDrills = playerSummaries.filter((p) => p.did_drills).length;
  const avgCompletionPct =
    playerSummaries.length > 0
      ? Math.round(
          playerSummaries.reduce((acc, p) => acc + p.completion_pct, 0) /
            playerSummaries.length,
        )
      : 0;

  const avgSavedPct =
    totalOrigBytes > 0
      ? Math.max(
          0,
          Math.round(((totalOrigBytes - totalOptBytes) / totalOrigBytes) * 100),
        )
      : 0;

  return {
    month,
    month_label: formatMonthLabel(month),
    team: {
      name: settings.team_name,
      game: settings.game_title,
      daily_image_limit: settings.daily_image_limit,
    },
    target_days: targetDays,
    approved: params.approved ?? existingSaved?.approved ?? false,
    approved_by:
      params.approvedBy !== undefined
        ? params.approvedBy
        : existingSaved?.approved_by ?? null,
    approved_at:
      params.approvedAt !== undefined
        ? params.approvedAt
        : existingSaved?.approved_at ?? null,
    notes:
      params.notes !== undefined ? params.notes : existingSaved?.notes ?? "",
    totals: {
      players_count: playerSummaries.length,
      players_did_drills: playersDidDrills,
      total_images: totalImagesAll,
      active_days_team: teamDays.size,
      exif_matched_images: playerSummaries.reduce(
        (acc, p) => acc + p.exif_matched_images,
        0,
      ),
      exif_mismatch_images: playerSummaries.reduce(
        (acc, p) => acc + p.exif_mismatch_images,
        0,
      ),
      exif_missing_images: playerSummaries.reduce(
        (acc, p) => acc + p.exif_missing_images,
        0,
      ),
      duplicate_images: playerSummaries.reduce(
        (acc, p) => acc + p.duplicate_images,
        0,
      ),
      avg_completion_pct: avgCompletionPct,
      avg_saved_bytes_pct: avgSavedPct,
    },
    players: playerSummaries,
  };
}

export async function loadPublicDashboard(
  requestedMonth?: string,
): Promise<PublicDashboardData> {
  const today = getTodayIst();
  const month =
    requestedMonth && isValidMonthKey(requestedMonth)
      ? requestedMonth
      : getCurrentMonthIst();

  const emptyOverview = computeMonthlySummaryJson({
    month,
    settings: DEFAULT_TEAM_SETTINGS,
    players: [],
    uploads: [],
  });

  const emptyFinanceTotals = computeFinanceTotals([]);
  const emptyScrimsReportDays: ScrimsReportDay[] = [];

  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      setupError: null,
      month,
      today,
      settings: DEFAULT_TEAM_SETTINGS,
      players: [],
      todayUploads: [],
      todayUploadsByPlayer: {},
      calendarDays: buildCalendarDays({
        month,
        players: [],
        uploads: [],
        archives: [],
      }),
      financeTotals: emptyFinanceTotals,
      scrimsReportDays: emptyScrimsReportDays,
      liveOverview: emptyOverview,
      savedOverview: null,
    };
  }

  // Automatic throttled sweep: deletes ONLY images that are BOTH approved AND >= 24h old
  await cleanupApprovedExpiredUploads(false);

  try {
    const sb = getPublicSupabase();
    const txnsQuery = hasSecretKey()
      ? getServerSupabase()
          .from("team_transactions")
          .select("id, txn_type, category, amount, title, txn_date")
          .order("txn_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(2000)
      : Promise.resolve({
          data: [] as Array<
            Pick<TeamTransaction, "id" | "txn_type" | "category" | "amount" | "title" | "txn_date">
          >,
          error: null,
        });

    const [settingsRes, playersRes, uploadsRes, archiveRes, savedRes, txnsRes] =
      await Promise.all([
        sb.from("team_settings").select("*").eq("id", 1).maybeSingle(),
        sb
          .from("players_public")
          .select("*")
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
        txnsQuery,
      ]);

    const firstErr =
      settingsRes.error || playersRes.error || uploadsRes.error || savedRes.error;
    if (firstErr) {
      return {
        configured: true,
        setupError: firstErr.message,
        month,
        today,
        settings: DEFAULT_TEAM_SETTINGS,
        players: [],
        todayUploads: [],
        todayUploadsByPlayer: {},
        calendarDays: buildCalendarDays({
          month,
          players: [],
          uploads: [],
          archives: [],
        }),
        financeTotals: emptyFinanceTotals,
        scrimsReportDays: emptyScrimsReportDays,
        liveOverview: emptyOverview,
        savedOverview: null,
      };
    }

    const settings = (settingsRes.data || DEFAULT_TEAM_SETTINGS) as TeamSettings;
    const players = (playersRes.data || []) as PublicPlayer[];
    const playerMap = new Map(players.map((p) => [p.id, p]));

    const uploads = ((uploadsRes.data || []) as DrillUpload[]).map((u) => ({
      ...u,
      player: playerMap.get(u.player_id) || null,
    }));

    // Handle gracefully if user hasn't re-run upgraded schema.sql yet
    const archives = archiveRes.error
      ? []
      : ((archiveRes.data || []) as DrillDailyArchive[]);

    const rawTxns = txnsRes.error ? [] : ((txnsRes.data || []) as TeamTransaction[]);
    const financeTotals = computeFinanceTotals(rawTxns);
    const scrimsReportDays = buildScrimsReportDays(rawTxns);

    const todayUploads = uploads.filter((u) => u.drill_date === today);

    const todayUploadsByPlayer: Record<string, number> = {};
    for (const u of todayUploads) {
      todayUploadsByPlayer[u.player_id] =
        (todayUploadsByPlayer[u.player_id] || 0) + 1;
    }
    for (const a of archives) {
      if (a.drill_date === today) {
        todayUploadsByPlayer[a.player_id] =
          (todayUploadsByPlayer[a.player_id] || 0) + Number(a.images_count || 0);
      }
    }

    const calendarDays = buildCalendarDays({
      month,
      players,
      uploads,
      archives,
    });

    const savedOverview = (savedRes.data || null) as MonthlyOverviewRecord | null;
    const liveOverview = computeMonthlySummaryJson({
      month,
      settings,
      players,
      uploads,
      archives,
      existingSaved: savedOverview,
    });

    return {
      configured: true,
      setupError: null,
      month,
      today,
      settings,
      players,
      todayUploads,
      todayUploadsByPlayer,
      calendarDays,
      financeTotals,
      scrimsReportDays,
      liveOverview,
      savedOverview,
    };
  } catch (err) {
    return {
      configured: true,
      setupError:
        err instanceof Error ? err.message : "Failed to load Supabase data",
      month,
      today,
      settings: DEFAULT_TEAM_SETTINGS,
      players: [],
      todayUploads: [],
      todayUploadsByPlayer: {},
      calendarDays: buildCalendarDays({
        month,
        players: [],
        uploads: [],
        archives: [],
      }),
      financeTotals: emptyFinanceTotals,
      scrimsReportDays: emptyScrimsReportDays,
      liveOverview: emptyOverview,
      savedOverview: null,
    };
  }
}
