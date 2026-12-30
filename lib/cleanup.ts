import { DRILL_BUCKET, getServerSupabase, hasSecretKey } from "./supabase";
import type { DrillDailyArchive, DrillUpload } from "./types";

const RETENTION_MS = 24 * 60 * 60 * 1000; // 24 hours
const THROTTLE_MS = 5 * 60 * 1000; // Run automatic sweep at most every 5 min
let lastSweepAt = 0;

export interface CleanupResult {
  deletedCount: number;
  storageRemovedCount: number;
  skipped?: boolean;
  error?: string;
}

/**
 * Deletes drill images ONLY when BOTH conditions are met:
 *   1. `is_approved = true` (approved by admin — either per-image/day or via monthly approval)
 *   2. `created_at <= now() - 24 hours` (at least 24 hours old)
 *
 * Before deleting each file + row, rolls its counts into `drill_daily_archive`
 * so monthly overview stats remain 100% intact forever.
 */
export async function cleanupApprovedExpiredUploads(
  force = false,
): Promise<CleanupResult> {
  if (!hasSecretKey()) {
    return { deletedCount: 0, storageRemovedCount: 0, skipped: true };
  }

  const now = Date.now();
  if (!force && now - lastSweepAt < THROTTLE_MS) {
    return { deletedCount: 0, storageRemovedCount: 0, skipped: true };
  }
  lastSweepAt = now;

  try {
    const sb = getServerSupabase();
    const cutoffIso = new Date(now - RETENTION_MS).toISOString();

    const { data: expired, error } = await sb
      .from("drill_uploads")
      .select(
        "id, player_id, drill_date, month_key, storage_path, date_match_status, sha256_hash, original_size_bytes, optimized_size_bytes, is_approved, created_at",
      )
      .eq("is_approved", true)
      .lte("created_at", cutoffIso)
      .limit(200);

    if (error) {
      return { deletedCount: 0, storageRemovedCount: 0, error: error.message };
    }

    const rows = (expired || []) as Array<
      Pick<
        DrillUpload,
        | "id"
        | "player_id"
        | "drill_date"
        | "month_key"
        | "storage_path"
        | "date_match_status"
        | "sha256_hash"
        | "original_size_bytes"
        | "optimized_size_bytes"
      >
    >;

    if (rows.length === 0) {
      return { deletedCount: 0, storageRemovedCount: 0 };
    }

    // Group deltas by (player_id, drill_date) to archive stats before deletion
    const hashCounts = new Map<string, number>();
    for (const r of rows) {
      if (r.sha256_hash) {
        hashCounts.set(r.sha256_hash, (hashCounts.get(r.sha256_hash) || 0) + 1);
      }
    }

    const grouped = new Map<string, DrillDailyArchive>();
    for (const r of rows) {
      const key = `${r.player_id}::${r.drill_date}`;
      const existing = grouped.get(key) || {
        player_id: r.player_id,
        drill_date: r.drill_date,
        month_key: r.month_key,
        images_count: 0,
        exif_matched_count: 0,
        exif_mismatch_count: 0,
        exif_missing_count: 0,
        duplicate_count: 0,
        original_bytes: 0,
        optimized_bytes: 0,
      };
      existing.images_count += 1;
      if (r.date_match_status === "matched") existing.exif_matched_count += 1;
      else if (r.date_match_status === "mismatch") existing.exif_mismatch_count += 1;
      else existing.exif_missing_count += 1;
      if (r.sha256_hash && (hashCounts.get(r.sha256_hash) || 0) > 1) {
        existing.duplicate_count += 1;
      }
      existing.original_bytes += Number(r.original_size_bytes || 0);
      existing.optimized_bytes += Number(r.optimized_size_bytes || 0);
      grouped.set(key, existing);
    }

    // Fetch existing archive rows so we accumulate instead of overwriting
    const affectedDates = Array.from(new Set(rows.map((r) => r.drill_date)));
    const { data: existingArchives } = await sb
      .from("drill_daily_archive")
      .select("*")
      .in("drill_date", affectedDates);

    const existingMap = new Map<string, DrillDailyArchive>();
    for (const a of (existingArchives || []) as DrillDailyArchive[]) {
      existingMap.set(`${a.player_id}::${a.drill_date}`, a);
    }

    const upsertRows: DrillDailyArchive[] = [];
    for (const [key, delta] of grouped.entries()) {
      const prev = existingMap.get(key);
      upsertRows.push({
        player_id: delta.player_id,
        drill_date: delta.drill_date,
        month_key: delta.month_key,
        images_count: Number(prev?.images_count || 0) + delta.images_count,
        exif_matched_count:
          Number(prev?.exif_matched_count || 0) + delta.exif_matched_count,
        exif_mismatch_count:
          Number(prev?.exif_mismatch_count || 0) + delta.exif_mismatch_count,
        exif_missing_count:
          Number(prev?.exif_missing_count || 0) + delta.exif_missing_count,
        duplicate_count:
          Number(prev?.duplicate_count || 0) + delta.duplicate_count,
        original_bytes: Number(prev?.original_bytes || 0) + delta.original_bytes,
        optimized_bytes:
          Number(prev?.optimized_bytes || 0) + delta.optimized_bytes,
      });
    }

    // Only delete images if archiving succeeds (so monthly stats are never lost)
    const { error: archiveErr } = await sb
      .from("drill_daily_archive")
      .upsert(upsertRows, { onConflict: "player_id,drill_date" });

    if (archiveErr) {
      return {
        deletedCount: 0,
        storageRemovedCount: 0,
        error: `Archive step failed (deletion skipped): ${archiveErr.message}`,
      };
    }

    const storagePaths = rows
      .map((r) => r.storage_path)
      .filter((p): p is string => Boolean(p));
    let storageRemovedCount = 0;

    if (storagePaths.length > 0) {
      const { data: removed, error: storageErr } = await sb.storage
        .from(DRILL_BUCKET)
        .remove(storagePaths);
      if (!storageErr) {
        storageRemovedCount = removed?.length ?? storagePaths.length;
      }
    }

    const rowIds = rows.map((r) => r.id);
    const { error: deleteErr } = await sb
      .from("drill_uploads")
      .delete()
      .in("id", rowIds);

    if (deleteErr) {
      return {
        deletedCount: 0,
        storageRemovedCount,
        error: deleteErr.message,
      };
    }

    return { deletedCount: rowIds.length, storageRemovedCount };
  } catch (err) {
    return {
      deletedCount: 0,
      storageRemovedCount: 0,
      error: err instanceof Error ? err.message : "Cleanup failed",
    };
  }
}
