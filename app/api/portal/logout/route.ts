import { NextResponse } from "next/server";
import { PLAYER_COOKIE_NAME } from "@/lib/auth";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(PLAYER_COOKIE_NAME);
  return res;
}
