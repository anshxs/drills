import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession, hashPin } from "@/lib/auth";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";

const PlayerUpdateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  ign: z.string().trim().min(1).max(50),
  role: z.string().trim().min(1).max(40),
  uid: z.string().trim().max(40).optional().nullable(),
  phone: z.string().trim().max(24).optional().nullable(),
  email: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  bio: z.string().trim().max(240).optional().nullable(),
  avatar_url: z
    .string()
    .trim()
    .max(400)
    .refine(
      (v) => v === "" || /^https?:\/\//i.test(v),
      "Avatar URL must start with http:// or https://",
    )
    .optional()
    .nullable(),
  is_active: z.boolean().optional(),
  newPin: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{4,12}$/.test(v), "PIN must be 4–12 digits")
    .optional(),
});

const SettingsUpdateSchema = z.object({
  kind: z.literal("settings"),
  team_name: z.string().trim().min(1).max(60),
  tagline: z.string().trim().max(140),
  game_title: z.string().trim().min(1).max(40),
  daily_image_limit: z.number().int().min(1).max(5),
  monthly_target_days: z.number().int().min(1).max(31),
});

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

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const sb = getServerSupabase();

  if (body.kind === "settings") {
    const parsed = SettingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || "Invalid settings." },
        { status: 400 },
      );
    }

    const { data, error } = await sb
      .from("team_settings")
      .upsert(
        {
          id: 1,
          team_name: parsed.data.team_name,
          tagline: parsed.data.tagline,
          game_title: parsed.data.game_title,
          daily_image_limit: parsed.data.daily_image_limit,
          monthly_target_days: parsed.data.monthly_target_days,
        },
        { onConflict: "id" },
      )
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, settings: data });
  }

  const parsed = PlayerUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid player data." },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const update: Record<string, unknown> = {
    name: d.name,
    ign: d.ign,
    role: d.role,
    uid: d.uid || null,
    phone: d.phone || null,
    email: d.email || null,
    address: d.address || null,
    bio: d.bio || null,
    avatar_url: d.avatar_url || null,
  };
  if (d.is_active !== undefined) update.is_active = d.is_active;
  if (d.newPin) update.pin_hash = hashPin(d.newPin);

  const { data: updated, error } = await sb
    .from("players")
    .update(update)
    .eq("id", d.id)
    .select(
      "id, slot_number, slug, name, ign, role, uid, phone, email, address, avatar_url, bio, is_active, created_at, updated_at",
    )
    .single();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, player: updated });
}
