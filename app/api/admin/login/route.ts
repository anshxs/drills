import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  sessionCookieOptions,
  verifyAdminPin,
} from "@/lib/auth";

const PinSchema = z.object({
  pin: z.string().min(4).max(32),
});

export async function POST(req: NextRequest) {
  if (!(process.env.ADMIN_PIN || "").trim()) {
    return NextResponse.json(
      {
        ok: false,
        error: "ADMIN_PIN is not configured in .env.local yet.",
      },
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

  const parsed = PinSchema.safeParse(body);
  if (!parsed.success || !verifyAdminPin(parsed.data.pin)) {
    return NextResponse.json(
      { ok: false, error: "Incorrect Admin PIN." },
      { status: 401 },
    );
  }

  const token = createAdminSessionToken();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE_NAME, token, sessionCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(ADMIN_COOKIE_NAME);
  return res;
}
