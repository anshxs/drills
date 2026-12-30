import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminSession } from "@/lib/auth";
import { getTodayIst, isValidDateKey } from "@/lib/dates";
import { getServerSupabase, hasSecretKey } from "@/lib/supabase";

const TransactionSchema = z.object({
  id: z.string().uuid().optional(),
  txn_type: z.enum(["profit", "expense"]),
  category: z.enum(["scrims", "distributed"]),
  amount: z.number().finite().positive("Amount must be greater than 0").max(10000000),
  title: z.string().trim().min(1, "Title is required").max(80),
  txn_date: z.string().optional(),
  notes: z.string().trim().max(240).optional().nullable(),
  player_id: z.string().uuid().optional().nullable(),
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
    .from("team_transactions")
    .select("*")
    .order("txn_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, transactions: (data || []).map((t) => ({ ...t, amount: Number(t.amount || 0) })) },
    { headers: { "Cache-Control": "no-store" } },
  );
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

  const parsed = TransactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid transaction data." },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const txnDate = d.txn_date && isValidDateKey(d.txn_date) ? d.txn_date : getTodayIst();
  const payload = {
    txn_type: d.txn_type,
    category: d.category,
    amount: Number(d.amount.toFixed(2)),
    title: d.title,
    txn_date: txnDate,
    notes: d.notes || null,
    player_id: d.player_id || null,
  };

  const sb = getServerSupabase();
  const query = d.id
    ? sb.from("team_transactions").update(payload).eq("id", d.id).select("*").single()
    : sb.from("team_transactions").insert(payload).select("*").single();

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, transaction: { ...data, amount: Number(data.amount || 0) } });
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
    return NextResponse.json({ ok: false, error: "Valid transaction id is required." }, { status: 400 });
  }

  const sb = getServerSupabase();
  const { error } = await sb.from("team_transactions").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
