import React from "react";
import { Database, Terminal } from "lucide-react";

export default function SetupNotice({
  setupError,
}: {
  setupError?: string | null;
}) {
  return (
    <div className="bg-white border border-amber-200 rounded-[24px] p-5 space-y-3 shadow-[0_1px_2px_rgba(9,9,11,0.025)]">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
          <Database className="w-4 h-4 text-amber-700" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-950">
            {setupError
              ? "Supabase Connection Needs Attention"
              : "Connect Your New Supabase Project"}
          </h2>
          <p className="text-xs text-zinc-600 mt-0.5 leading-relaxed">
            {setupError
              ? setupError
              : "Add your new Supabase project URL, publishable key, and secret key in drills/.env.local, then run drills/supabase/schema.sql once in the SQL Editor."}
          </p>
        </div>
      </div>

      <div className="rounded-2xl bg-zinc-950 text-zinc-100 p-3.5 text-[11px] font-mono overflow-x-auto space-y-1">
        <div className="flex items-center gap-1.5 text-zinc-400 mb-1.5">
          <Terminal className="w-3.5 h-3.5" />
          <span>drills/.env.local</span>
        </div>
        <p>NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co</p>
        <p>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...</p>
        <p>SUPABASE_SECRET_KEY=sb_secret_...</p>
        <p>ADMIN_PIN=your_secret_pin</p>
        <p>DRILLS_SESSION_SECRET=long_random_secret</p>
      </div>

      <p className="text-[11px] text-zinc-500">
        Starter player PINs seeded by <code className="font-mono text-zinc-800">supabase/schema.sql</code>:{" "}
        <span className="font-mono font-semibold text-zinc-800">
          1111, 2222, 3333, 4444, 5555
        </span>{" "}
        (slots 1–5). Change them immediately inside <span className="font-semibold text-zinc-800">/admin</span>.
      </p>
    </div>
  );
}
