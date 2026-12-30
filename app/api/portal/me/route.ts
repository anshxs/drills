import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getPlayerSession, hashPin, verifyPin } from "@/lib/auth";
import { getCurrentMonthIst, getTodayIst, isTaskScheduledForDate } from "@/lib/dates";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";
import type { DrillTask } from "@/lib/types";

const ProfileUpdateSchema = z.object({
  uid: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  bio: z.string().trim().max(240).optional().nullable(),
  currentPin: z.string().trim().optional(),
  newPin: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^\d{4,12}$/.test(v),
      "New PIN must be 4–12 digits",
    )
    .optional(),
});

export async function GET() {
  if (!hasSecretKey()) {
    return NextResponse.json(
      { ok: false, error: "Supabase server key not configured." },
      { status: 503 },
    );
  }

  const session = await getPlayerSession();
  if (!session) {
    return NextResponse.json({ ok: true, authenticated: false });
  }

  const sb = getServerSupabase();
  const today = getTodayIst();
  const month = getCurrentMonthIst();

  const [playerRes, uploadsRes, archiveRes, settingsRes, tasksRes] = await Promise.all([
    sb
      .from("players")
      .select(
        "id, slot_number, slug, name, ign, role, uid, phone, email, address, avatar_url, bio, is_active, created_at, updated_at",
      )
      .eq("id", session.playerId)
      .maybeSingle(),
    sb
      .from("drill_uploads")
      .select("*")
      .eq("player_id", session.playerId)
      .order("created_at", { ascending: false })
      .limit(100),
    sb
      .from("drill_daily_archive")
      .select("drill_date, month_key, images_count")
      .eq("player_id", session.playerId)
      .eq("month_key", month),
    sb.from("team_settings").select("daily_image_limit").eq("id", 1).maybeSingle(),
    sb
      .from("drill_tasks")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);

  if (playerRes.error || !playerRes.data) {
    return NextResponse.json({ ok: true, authenticated: false });
  }

  const uploads = uploadsRes.data || [];
  const archives = archiveRes.error ? [] : archiveRes.data || [];
  const archivedToday = archives
    .filter((a) => a.drill_date === today)
    .reduce((sum, a) => sum + Number(a.images_count || 0), 0);
  const archivedMonth = archives.reduce(
    (sum, a) => sum + Number(a.images_count || 0),
    0,
  );
  const todayUploads = uploads.filter((u) => u.drill_date === today);
  const todayCount = todayUploads.length + archivedToday;
  const monthCount =
    uploads.filter((u) => u.month_key === month).length + archivedMonth;
  const dailyLimit = Number(settingsRes.data?.daily_image_limit ?? 5);

  const rawTasks = tasksRes.error ? [] : ((tasksRes.data || []) as DrillTask[]);
  const dueTasks = rawTasks.filter((t) => {
    const assigned = Array.isArray(t.assigned_player_ids) ? t.assigned_player_ids : [];
    const forPlayer = assigned.length === 0 || assigned.includes(session.playerId);
    return forPlayer && isTaskScheduledForDate(t, today);
  });

  const todayTaskCounts: Record<string, number> = {};
  for (const u of todayUploads) {
    if (u.task_id) {
      todayTaskCounts[u.task_id] = (todayTaskCounts[u.task_id] || 0) + 1;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      authenticated: true,
      today,
      month,
      dailyLimit,
      todayCount,
      remainingToday: Math.max(0, dailyLimit - todayCount),
      monthCount,
      player: playerRes.data,
      uploads,
      tasks: dueTasks,
      tasksTableReady: !tasksRes.error,
      todayTaskCounts,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(req: NextRequest) {
  if (!hasSecretKey()) {
    return NextResponse.json(
      { ok: false, error: "Supabase server key not configured." },
      { status: 503 },
    );
  }

  const session = await getPlayerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Please unlock your portal with your PIN first." },
      { status: 401 },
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

  const parsed = ProfileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Invalid profile data.";
    return NextResponse.json({ ok: false, error: firstIssue }, { status: 400 });
  }

  const sb = getServerSupabase();
  const data = parsed.data;
  // Players can only edit uid, address, bio, and their own PIN.
  const updatePayload: Record<string, string | null> = {
    uid: data.uid || null,
    address: data.address || null,
    bio: data.bio || null,
  };

  if (data.newPin) {
    const { data: current } = await sb
      .from("players")
      .select("pin_hash")
      .eq("id", session.playerId)
      .maybeSingle();

    if (!data.currentPin || !verifyPin(data.currentPin, current?.pin_hash).ok) {
      return NextResponse.json(
        { ok: false, error: "Current PIN is incorrect." },
        { status: 400 },
      );
    }
    updatePayload.pin_hash = hashPin(data.newPin);
  }

  const { data: updated, error } = await sb
    .from("players")
    .update(updatePayload)
    .eq("id", session.playerId)
    .select(
      "id, slot_number, slug, name, ign, role, uid, phone, email, address, avatar_url, bio, is_active, created_at, updated_at",
    )
    .single();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, player: updated });
}
