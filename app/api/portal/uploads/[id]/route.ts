import { NextRequest, NextResponse } from "next/server";
import { getAdminSession, getPlayerSession } from "@/lib/auth";
import { DRILL_BUCKET, getServerSupabase, hasSecretKey } from "@/lib/supabase";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!hasSecretKey()) {
    return NextResponse.json(
      { ok: false, error: "Supabase server key not configured." },
      { status: 503 },
    );
  }

  const [adminSession, playerSession] = await Promise.all([
    getAdminSession(),
    getPlayerSession(),
  ]);
  if (!adminSession && !playerSession) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized." },
      { status: 401 },
    );
  }

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { ok: false, error: "Invalid upload ID." },
      { status: 400 },
    );
  }

  const sb = getServerSupabase();
  const { data: row, error } = await sb
    .from("drill_uploads")
    .select("id, player_id, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (error || !row) {
    return NextResponse.json(
      { ok: false, error: "Upload not found." },
      { status: 404 },
    );
  }

  if (!adminSession && playerSession?.playerId !== row.player_id) {
    return NextResponse.json(
      { ok: false, error: "You can only delete your own drill images." },
      { status: 403 },
    );
  }

  await sb.from("drill_uploads").delete().eq("id", row.id);
  if (row.storage_path) {
    await sb.storage.from(DRILL_BUCKET).remove([row.storage_path]);
  }

  return NextResponse.json({ ok: true });
}
