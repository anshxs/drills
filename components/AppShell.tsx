"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Upload } from "lucide-react";
import { formatShortDate, getTodayIst } from "@/lib/dates";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const todayLabel = formatShortDate(getTodayIst());

  return (
    <div className="min-h-dvh flex flex-col bg-[#f5f6f8] text-zinc-950">
      {/* Minimal Single-Row Header — zero nav tabs, zero visible admin link */}
      <header className="sticky top-0 z-30 bg-[#f5f6f8]/85 backdrop-blur-md">
        <div className="max-w-md mx-auto px-4 h-13 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-w-0 shrink-0">
            <img
              src="/glenn-logo.svg"
              alt="Glenn Esports"
              className="h-4.5 w-auto object-contain"
            />
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-medium text-zinc-600 tabular-nums">
              {todayLabel}
            </span>
            {pathname === "/" && (
              <Link
                href="/portal"
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-zinc-950 hover:bg-zinc-800 active:scale-95 text-white text-[11px] font-semibold transition"
              >
                <Upload className="w-3 h-3" />
                Upload
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Single-Screen Container */}
      <main className="flex-1 w-full max-w-md mx-auto px-4 pt-3.5 pb-safe">
        {children}
      </main>
    </div>
  );
}
