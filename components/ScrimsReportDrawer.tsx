"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { formatInr, formatShortDate } from "@/lib/dates";
import type { ScrimsReportDay } from "@/lib/types";

export default function ScrimsReportDrawer({
  days,
  total,
  onClose,
}: {
  days: ScrimsReportDay[];
  total: number;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div
        className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scrims Report"
        className="relative z-10 w-full max-w-md max-h-[80dvh] rounded-t-[24px] bg-white shadow-2xl flex flex-col overflow-hidden pb-safe"
      >
        {/* Handle bar */}
        <div className="pt-2.5 pb-1 flex justify-center shrink-0">
          <span className="w-9 h-1 rounded-full bg-zinc-200" />
        </div>

        {/* Header */}
        <div className="px-4 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-zinc-950 truncate">
              Scrims Report
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0 ${
                total > 0
                  ? "bg-emerald-50 text-emerald-700"
                  : total < 0
                    ? "bg-red-50 text-red-600"
                    : "bg-zinc-100 text-zinc-700"
              }`}
            >
              {formatInr(total, true)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report"
            className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-600 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Daywise grouped scrims transactions */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {days.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-400">
              No scrims transactions yet.
            </p>
          ) : (
            days.map((day) => (
              <div
                key={day.date}
                className="rounded-2xl bg-zinc-50 overflow-hidden"
              >
                <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-zinc-200/60">
                  <span className="text-[11px] font-semibold text-zinc-800">
                    {formatShortDate(day.date)}
                  </span>
                  <span
                    className={`text-[11px] font-semibold tabular-nums ${
                      day.total > 0
                        ? "text-emerald-700"
                        : day.total < 0
                          ? "text-red-600"
                          : "text-zinc-600"
                    }`}
                  >
                    Day Total: {formatInr(day.total, true)}
                  </span>
                </div>

                <div className="divide-y divide-zinc-200/50">
                  {day.items.map((item) => {
                    const isProfit = item.txn_type === "profit";
                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2 flex items-center justify-between gap-3"
                      >
                        <span className="text-xs text-zinc-800 truncate">
                          {item.title}
                        </span>
                        <span
                          className={`text-xs font-medium tabular-nums shrink-0 ${
                            isProfit ? "text-emerald-700" : "text-red-600"
                          }`}
                        >
                          {formatInr(isProfit ? item.amount : -item.amount, true)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
