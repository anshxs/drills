import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  PLAYER_COOKIE_NAME,
  createAdminSessionToken,
  createPlayerSessionToken,
  hashPin,
  sessionCookieOptions,
  verifyAdminPin,
  verifyPin,
} from "@/lib/auth";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";

const LoginSchema = z.object({
  pin: z.string().trim().min(4).max(32),
  playerId: z.string().uuid().optional(),
});

/**
 * Single PIN gateway:
 * - If the entered PIN matches ADMIN_PIN -> opens the hidden /admin console.
 * - Otherwise matches against active players' PIN hashes (or specific playerId if passed).
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Enter a valid PIN (4+ characters)." },
      { status: 400 },
    );
  }

  const pin = parsed.data.pin;

  // Check ADMIN_PIN first (silently opens /admin without exposing Admin anywhere publicly)
  if ((process.env.ADMIN_PIN || "").trim() && verifyAdminPin(pin)) {
    const token = createAdminSessionToken();
    const res = NextResponse.json({
      ok: true,
      role: "admin",
      redirect: "/admin",
    });
    res.cookies.set(ADMIN_COOKIE_NAME, token, sessionCookieOptions());
    return res;
  }

  if (!hasSecretKey()) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Server Supabase key is not configured yet. Add SUPABASE_SECRET_KEY to .env.",
      },
      { status: 503 },
    );
  }

  if (!/^\d{4,12}$/.test(pin)) {
    return NextResponse.json(
      { ok: false, error: "Incorrect PIN. Try again." },
      { status: 401 },
    );
  }

  const sb = getServerSupabase();
  let query = sb
    .from("players")
    .select("id, slug, name, ign, role, is_active, pin_hash")
    .eq("is_active", true);

  if (parsed.data.playerId) {
    query = query.eq("id", parsed.data.playerId);
  }

  const { data: candidates, error } = await query;
  if (error || !candidates || candidates.length === 0) {
    return NextResponse.json(
      { ok: false, error: "No active players found." },
      { status: 404 },
    );
  }

  const matches: Array<{
    player: (typeof candidates)[number];
    needsUpgrade: boolean;
  }> = [];

  for (const player of candidates) {
    const check = verifyPin(pin, player.pin_hash);
    if (check.ok) {
      matches.push({ player, needsUpgrade: check.needsUpgrade });
    }
  }

  if (matches.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Incorrect PIN. Try again." },
      { status: 401 },
    );
  }

  if (matches.length > 1) {
    return NextResponse.json(
      {
        ok: false,
        error: "Multiple players share this PIN. Ask the team manager to assign unique PINs.",
      },
      { status: 409 },
    );
  }

  const { player, needsUpgrade } = matches[0];
  if (needsUpgrade) {
    await sb
      .from("players")
      .update({ pin_hash: hashPin(pin) })
      .eq("id", player.id);
  }

  const token = createPlayerSessionToken(player.id, player.slug);
  const res = NextResponse.json({
    ok: true,
    role: "player",
    redirect: "/portal",
    player: {
      id: player.id,
      slug: player.slug,
      name: player.name,
      ign: player.ign,
      role: player.role,
    },
  });
  res.cookies.set(PLAYER_COOKIE_NAME, token, sessionCookieOptions());
  return res;
}
