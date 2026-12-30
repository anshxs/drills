import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getPlayerSession } from "@/lib/auth";
import { getTodayIst, isTaskScheduledForDate, isValidDateKey } from "@/lib/dates";
import { detectImageMimeFromBytes, extForMime } from "@/lib/magic-bytes";
import { DRILL_BUCKET, getServerSupabase, hasSecretKey } from "@/lib/supabase";
import type { DrillTask } from "@/lib/types";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB optimized image max

const MetaSchema = z.object({
  drill_date: z.string().optional(),
  task_id: z.string().uuid().optional().nullable(),
  caption: z.string().max(200).optional().nullable(),
  original_filename: z.string().max(120).optional().nullable(),
  original_size_bytes: z.number().nonnegative().optional(),
  original_width: z.number().int().positive().max(20000).optional().nullable(),
  original_height: z.number().int().positive().max(20000).optional().nullable(),
  optimized_width: z.number().int().positive().max(20000).optional().nullable(),
  optimized_height: z.number().int().positive().max(20000).optional().nullable(),
  exif_created_at: z.string().max(80).optional().nullable(),
  exif_modified_at: z.string().max(80).optional().nullable(),
  exif_device: z.string().max(140).optional().nullable(),
  exif_software: z.string().max(140).optional().nullable(),
  exif_camera_settings: z.string().max(140).optional().nullable(),
  exif_gps_present: z.boolean().optional(),
  exif_details: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    )
    .optional(),
  sha256_hash: z.string().max(128).optional().nullable(),
});

function safeIsoOrNull(val: string | null | undefined): string | null {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function POST(req: NextRequest) {
  if (!hasSecretKey()) {
    return NextResponse.json(
      {
        ok: false,
        error: "SUPABASE_SECRET_KEY is required on the server to upload images.",
      },
      { status: 503 },
    );
  }

  const session = await getPlayerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Please unlock your player portal first." },
      { status: 401 },
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid multipart upload request." },
      { status: 400 },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "No image file provided." },
      { status: 400 },
    );
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Optimized image must be under 5 MB." },
      { status: 400 },
    );
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  const detectedMime = detectImageMimeFromBytes(buffer);
  if (!detectedMime) {
    return NextResponse.json(
      {
        ok: false,
        error: "Only real image files (JPEG, PNG, WebP, GIF) are allowed.",
      },
      { status: 400 },
    );
  }

  let rawMeta: unknown = {};
  const metaField = formData.get("metadata");
  if (typeof metaField === "string" && metaField.trim()) {
    try {
      rawMeta = JSON.parse(metaField);
    } catch {
      return NextResponse.json(
        { ok: false, error: "Malformed EXIF metadata payload." },
        { status: 400 },
      );
    }
  }

  const parsedMeta = MetaSchema.safeParse(rawMeta);
  if (!parsedMeta.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid metadata fields." },
      { status: 400 },
    );
  }

  const meta = parsedMeta.data;
  const drillDate =
    meta.drill_date && isValidDateKey(meta.drill_date)
      ? meta.drill_date
      : getTodayIst();
  const monthKey = drillDate.slice(0, 7);

  const sb = getServerSupabase();
  let validatedTaskId: string | null = null;

  if (meta.task_id) {
    const { data: taskRow, error: taskErr } = await sb
      .from("drill_tasks")
      .select("*")
      .eq("id", meta.task_id)
      .maybeSingle();

    if (taskErr || !taskRow) {
      return NextResponse.json(
        { ok: false, error: "Selected task was not found." },
        { status: 404 },
      );
    }

    const task = taskRow as DrillTask;
    const assigned = Array.isArray(task.assigned_player_ids) ? task.assigned_player_ids : [];
    const forPlayer = assigned.length === 0 || assigned.includes(session.playerId);

    if (!forPlayer || !isTaskScheduledForDate(task, drillDate)) {
      return NextResponse.json(
        { ok: false, error: "This task is not assigned to you today." },
        { status: 403 },
      );
    }

    const { count: taskCount } = await sb
      .from("drill_uploads")
      .select("id", { count: "exact", head: true })
      .eq("player_id", session.playerId)
      .eq("drill_date", drillDate)
      .eq("task_id", task.id);

    if ((taskCount ?? 0) >= task.max_images) {
      return NextResponse.json(
        {
          ok: false,
          error: `Task limit reached (${task.max_images} image${task.max_images === 1 ? "" : "s"} max for "${task.title}").`,
        },
        { status: 409 },
      );
    }

    validatedTaskId = task.id;
  } else {
    // Legacy non-task upload limit check (active + archived so purged approved images still count)
    const [settingsRes, countRes, archiveRes] = await Promise.all([
      sb.from("team_settings").select("daily_image_limit").eq("id", 1).maybeSingle(),
      sb
        .from("drill_uploads")
        .select("id", { count: "exact", head: true })
        .eq("player_id", session.playerId)
        .eq("drill_date", drillDate),
      sb
        .from("drill_daily_archive")
        .select("images_count")
        .eq("player_id", session.playerId)
        .eq("drill_date", drillDate)
        .maybeSingle(),
    ]);

    const dailyLimit = Math.min(
      5,
      Math.max(1, Number(settingsRes.data?.daily_image_limit ?? 5)),
    );
    const archivedToday = archiveRes.error ? 0 : Number(archiveRes.data?.images_count ?? 0);
    if ((countRes.count ?? 0) + archivedToday >= dailyLimit) {
      return NextResponse.json(
        {
          ok: false,
          error: `Daily limit reached (${dailyLimit} images max per player for ${drillDate}).`,
        },
        { status: 409 },
      );
    }
  }

  const ext = extForMime(detectedMime);
  const objectId = crypto.randomUUID();
  const safeSlug = session.slug.replace(/[^a-z0-9-_]/gi, "") || "player";
  const storagePath = `${monthKey}/${safeSlug}/${drillDate}/${objectId}.${ext}`;

  const { error: storageErr } = await sb.storage
    .from(DRILL_BUCKET)
    .upload(storagePath, buffer, {
      contentType: detectedMime,
      upsert: false,
      cacheControl: "31536000",
    });

  if (storageErr) {
    return NextResponse.json(
      { ok: false, error: `Storage upload failed: ${storageErr.message}` },
      { status: 500 },
    );
  }

  const { data: pubData } = sb.storage
    .from(DRILL_BUCKET)
    .getPublicUrl(storagePath);

  const serverSha =
    meta.sha256_hash && /^[a-f0-9]{64}$/i.test(meta.sha256_hash)
      ? meta.sha256_hash.toLowerCase()
      : crypto.createHash("sha256").update(buffer).digest("hex");

  const exifCreatedAt = safeIsoOrNull(meta.exif_created_at);
  const exifModifiedAt = safeIsoOrNull(meta.exif_modified_at);
  const dateMatchStatus = !exifCreatedAt
    ? "missing"
    : getTodayIst(new Date(exifCreatedAt)) === drillDate
      ? "matched"
      : "mismatch";

  // Strip any accidental GPS keys before persisting exif_details publicly
  const cleanDetails: Record<string, string | number | boolean | null> = {};
  if (meta.exif_details) {
    for (const [k, v] of Object.entries(meta.exif_details)) {
      if (/gps|lat|lon|altitude/i.test(k) && k !== "GpsTagPresent") continue;
      cleanDetails[k.slice(0, 60)] =
        typeof v === "string" ? v.slice(0, 140) : v;
    }
  }

  const { data: inserted, error: insertErr } = await sb
    .from("drill_uploads")
    .insert({
      player_id: session.playerId,
      task_id: validatedTaskId,
      drill_date: drillDate,
      month_key: monthKey,
      storage_path: storagePath,
      public_url: pubData.publicUrl,
      mime_type: detectedMime,
      original_filename: meta.original_filename || file.name.slice(0, 120),
      original_size_bytes: Math.round(meta.original_size_bytes || file.size),
      optimized_size_bytes: buffer.byteLength,
      original_width: meta.original_width ?? null,
      original_height: meta.original_height ?? null,
      optimized_width: meta.optimized_width ?? null,
      optimized_height: meta.optimized_height ?? null,
      exif_created_at: exifCreatedAt,
      exif_modified_at: exifModifiedAt,
      exif_device: meta.exif_device ?? null,
      exif_software: meta.exif_software ?? null,
      exif_camera_settings: meta.exif_camera_settings ?? null,
      exif_gps_present: Boolean(meta.exif_gps_present),
      exif_details: cleanDetails,
      sha256_hash: serverSha,
      date_match_status: dateMatchStatus,
      caption: meta.caption?.trim() || null,
    })
    .select("*")
    .single();

  if (insertErr) {
    await sb.storage.from(DRILL_BUCKET).remove([storagePath]);
    const status =
      insertErr.message.includes("DAILY_LIMIT_REACHED") ||
      insertErr.message.includes("TASK_LIMIT_REACHED")
        ? 409
        : 500;
    return NextResponse.json(
      { ok: false, error: insertErr.message },
      { status },
    );
  }

  return NextResponse.json({ ok: true, upload: inserted });
}
