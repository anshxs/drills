import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/auth";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";

const TaskSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().trim().min(1, "Task title is required").max(80),
    description: z.string().trim().max(240).optional().nullable(),
    max_images: z.number().int().min(1).max(10),
    schedule_type: z.enum(["daily", "days"]),
    days_of_week: z.array(z.number().int().min(0).max(6)).default([]),
    assigned_player_ids: z.array(z.string().uuid()).default([]),
    is_active: z.boolean().default(true),
    sort_order: z.number().int().min(0).max(1000).default(0),
  })
  .superRefine((val, ctx) => {
    if (val.schedule_type === "days" && val.days_of_week.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["days_of_week"],
        message: "Select at least one weekday for scheduled tasks.",
      });
    }
  });

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  if (!hasSecretKey()) {
    return NextResponse.json({ ok: false, error: "SUPABASE_SECRET_KEY not configured." }, { status: 503 });
  }

  const sb = getServerSupabase();
  const { data, error } = await sb
    .from("drill_tasks")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, tasks: data || [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  if (!hasSecretKey()) {
    return NextResponse.json({ ok: false, error: "SUPABASE_SECRET_KEY not configured." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = TaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid task payload." },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const uniqueDays =
    d.schedule_type === "daily"
      ? []
      : Array.from(new Set(d.days_of_week)).sort((a, b) => a - b);
  const uniquePlayers = Array.from(new Set(d.assigned_player_ids));

  const payload = {
    title: d.title,
    description: d.description || null,
    max_images: d.max_images,
    schedule_type: d.schedule_type,
    days_of_week: uniqueDays,
    assigned_player_ids: uniquePlayers,
    is_active: d.is_active,
    sort_order: d.sort_order,
  };

  const sb = getServerSupabase();
  const query = d.id
    ? sb.from("drill_tasks").update(payload).eq("id", d.id).select("*").single()
    : sb.from("drill_tasks").insert(payload).select("*").single();

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, task: data });
}

export async function DELETE(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Admin login required." }, { status: 401 });
  }
  if (!hasSecretKey()) {
    return NextResponse.json({ ok: false, error: "SUPABASE_SECRET_KEY not configured." }, { status: 503 });
  }

  const id = req.nextUrl.searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ ok: false, error: "Valid task id is required." }, { status: 400 });
  }

  const sb = getServerSupabase();
  const { error } = await sb.from("drill_tasks").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
