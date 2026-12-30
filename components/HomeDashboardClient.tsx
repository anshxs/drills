"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
} from "lucide-react";
import type { PublicDashboardData } from "@/lib/data";
import {
  formatInr,
  formatMonthLabel,
  formatShortDate,
  shiftMonth,
} from "@/lib/dates";
import type { CalendarDayEntry, DrillUpload } from "@/lib/types";
import ExifSheet from "./ExifSheet";
import ScrimsReportDrawer from "./ScrimsReportDrawer";
import SetupNotice from "./SetupNotice";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const EMERALD_HEX = "#a7f3d0"; // emerald-200

/** 4 progressive red shades for missed player slots (1 → 4/5 missed). */
function missedHex(missedCount: number): string {
  if (missedCount <= 1) return "#fecaca"; // red-200
  if (missedCount === 2) return "#fca5a5"; // red-300
  if (missedCount === 3) return "#f87171"; // red-400
  return "#ef4444"; // red-500 (4 or 5 missed)
}

/** Single-pass CSS gradient so sub-pixel rounding never creates white seam lines. */
function buildFiveSliceGradient(
  slots: Array<{ did_drill: boolean }>,
  missedCount: number,
): string {
  const missColor = missedHex(missedCount);
  const count = slots.length || 5;
  const stops = slots.map((slot, i) => {
    const color = slot.did_drill ? EMERALD_HEX : missColor;
    const start = (i / count) * 100;
    const end = ((i + 1) / count) * 100;
    return `${color} ${start}% ${end}%`;
  });
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

function dayTextClass(missedCount: number, isPast: boolean, isToday: boolean): string {
  if (!isPast && !isToday) return "text-zinc-400 font-normal";
  if (missedCount >= 4) return "text-white font-semibold";
  if (missedCount === 0) return isToday ? "text-emerald-950 font-semibold" : "text-emerald-950 font-medium";
  return isToday ? "text-zinc-950 font-semibold" : "text-zinc-950 font-medium";
}

export default function HomeDashboardClient({
  initialData,
}: {
  initialData: PublicDashboardData;
}) {
  const [data, setData] = useState<PublicDashboardData>(initialData);
  const [switching, setSwitching] = useState(false);
  const [selectedDay, setSelectedDay] = useState<CalendarDayEntry | null>(null);
  const [selectedUpload, setSelectedUpload] = useState<DrillUpload | null>(null);
  const [showScrimsReport, setShowScrimsReport] = useState(false);

  const financeTotals = data.financeTotals || {
    total: 0,
    scrims: 0,
    distributed: 0,
    total_profit: 0,
    total_expense: 0,
    count: 0,
  };
  const scrimsReportDays = data.scrimsReportDays || [];

  const groupedUploads = useMemo(() => {
    const groups = new Map<string, DrillUpload[]>();
    for (const u of data.todayUploads) {
      const key = u.player_id || u.player?.id || u.id;
      const list = groups.get(key);
      if (list) list.push(u);
      else groups.set(key, [u]);
    }
    return Array.from(groups.entries()).map(([playerKey, uploads]) => ({
      playerKey,
      player: uploads[0].player,
      uploads,
    }));
  }, [data.todayUploads]);

  const selectedSiblings = useMemo(() => {
    if (!selectedUpload) return undefined;
    const key = selectedUpload.player_id || selectedUpload.player?.id || selectedUpload.id;
    return groupedUploads.find((g) => g.playerKey === key)?.uploads;
  }, [selectedUpload, groupedUploads]);

  const hashCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of data.todayUploads) {
      if (u.sha256_hash) m.set(u.sha256_hash, (m.get(u.sha256_hash) || 0) + 1);
    }
    return m;
  }, [data.todayUploads]);

  const calendarGrid = useMemo(() => {
    const [y, m] = data.month.split("-").map(Number);
    if (!y || !m) return [];
    const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<{ day: number; key: string } | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, key: `${data.month}-${String(d).padStart(2, "0")}` });
    }
    return cells;
  }, [data.month]);

  const changeMonth = async (delta: number) => {
    const nextMonth = shiftMonth(data.month, delta);
    setSwitching(true);
    setSelectedDay(null);
    try {
      const res = await fetch(
        `/api/overview?month=${encodeURIComponent(nextMonth)}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const json = (await res.json()) as PublicDashboardData & { ok: boolean };
        setData(json);
      }
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {(!data.configured || data.setupError) && (
        <SetupNotice setupError={data.setupError} />
      )}

      {/* Ultra-Compact Borderless Calendar — seamless gradient 5-slice background */}
      <section className="rounded-2xl bg-white p-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
        {/* Calendar Header */}
        <div className="relative flex items-center justify-center pb-1.5">
          <button
            type="button"
            disabled={switching}
            onClick={() => void changeMonth(-1)}
            aria-label="Previous month"
            className="absolute left-0 h-6 w-6 inline-flex items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <h1 className="text-xs font-semibold tracking-tight text-zinc-950 flex items-center gap-1.5">
            {switching && <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />}
            {formatMonthLabel(data.month)}
          </h1>

          <button
            type="button"
            disabled={switching}
            onClick={() => void changeMonth(1)}
            aria-label="Next month"
            className="absolute right-0 h-6 w-6 inline-flex items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Weekday Row */}
        <div className="grid grid-cols-7 mb-0.5">
          {WEEKDAYS.map((w) => (
            <div
              key={w}
              className="h-5 flex items-center justify-center text-[10px] font-medium text-zinc-400 select-none"
            >
              {w}
            </div>
          ))}
        </div>

        {/* Date Grid — no borders, single-pass gradient (zero sub-pixel seams), compact */}
        <div className="grid grid-cols-7 gap-[2px]">
          {calendarGrid.map((cell, idx) => {
            if (!cell) return <div key={`blank-${idx}`} className="h-8" />;

            const entry = data.calendarDays[cell.key];
            const isToday = cell.key === data.today;
            const isPast = cell.key < data.today;
            const missedCount = entry?.missed_count ?? 5;
            const isSelected = selectedDay?.date === cell.key;

            const slots =
              entry?.slots ||
              Array.from({ length: 5 }, (_, s) => ({
                slot_number: s + 1,
                did_drill: false,
              }));

            const bgStyle =
              isPast || isToday
                ? { backgroundImage: buildFiveSliceGradient(slots, missedCount) }
                : undefined;

            return (
              <button
                key={cell.key}
                type="button"
                onClick={() =>
                  setSelectedDay((prev) =>
                    prev?.date === cell.key ? null : entry || null,
                  )
                }
                style={bgStyle}
                aria-label={`${cell.key}: ${entry?.done_count ?? 0} of 5 uploaded`}
                className={`relative h-8 rounded-[5px] overflow-hidden flex items-center justify-center transition active:scale-95 cursor-pointer ${
                  isSelected
                    ? "border-4 border-zinc-950"
                    : isToday
                      ? "border-1 border-zinc-900"
                      : ""
                } ${!isPast && !isToday ? "hover:bg-zinc-100" : ""}`}
              >
                <span
                  className={`relative z-10 text-[11px] tabular-nums leading-none ${dayTextClass(
                    missedCount,
                    isPast,
                    isToday,
                  )}`}
                >
                  {cell.day}
                </span>
              </button>
            );
          })}
        </div>

        {/* Minimal legend */}
        <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-400 px-0.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px] bg-emerald-200" />
              Done
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex overflow-hidden rounded-[2px]">
                <span className="w-1.5 h-2 bg-red-200" />
                <span className="w-1.5 h-2 bg-red-300" />
                <span className="w-1.5 h-2 bg-red-400" />
                <span className="w-1.5 h-2 bg-red-500" />
              </span>
              Missed
            </span>
          </div>
          <span className="tabular-nums">max 5/day</span>
        </div>

        {/* Inline day breakdown on tap */}
        {selectedDay && (
          <div className="mt-2.5 pt-2.5 border-t border-zinc-100 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-zinc-950">
                {formatShortDate(selectedDay.date)}
              </span>
              <span className="text-zinc-500 tabular-nums">
                {selectedDay.done_count}/5 done
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {selectedDay.slots.map((s) => {
                const isPastOrToday = selectedDay.date <= data.today;
                return (
                  <div
                    key={s.slot_number}
                    className={`rounded-md px-1 py-1.5 text-center text-[10px] ${
                      s.did_drill
                        ? "bg-emerald-50 text-emerald-800"
                        : isPastOrToday
                          ? "bg-red-50 text-red-700"
                          : "bg-zinc-50 text-zinc-500"
                    }`}
                  >
                    <p className="font-medium truncate">{s.ign}</p>
                    <p className="text-[9px] tabular-nums opacity-75">
                      {s.did_drill ? `${s.images_count}` : isPastOrToday ? "Miss" : "—"}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 3 Minimal Finance Cards: Total, Scrims, Distributed (counts only) */}
      <section className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-white px-2.5 py-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
          <p className="text-[10px] font-medium text-zinc-400 truncate">Total</p>
          <p
            className={`text-sm font-semibold tabular-nums tracking-tight mt-0.5 truncate ${
              financeTotals.total > 0
                ? "text-emerald-700"
                : financeTotals.total < 0
                  ? "text-red-600"
                  : "text-zinc-950"
            }`}
          >
            {formatInr(financeTotals.total)}
          </p>
        </div>

        <div className="rounded-2xl bg-white px-2.5 py-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10px] font-medium text-zinc-400 truncate">Scrims</p>
            <button
              type="button"
              onClick={() => setShowScrimsReport(true)}
              className="text-[9px] font-medium text-blue-500 hover:text-blue-900 underline underline-offset-2 cursor-pointer shrink-0 leading-none"
            >
              Report
            </button>
          </div>
          <p
            className={`text-sm font-semibold tabular-nums tracking-tight mt-0.5 truncate ${
              financeTotals.scrims > 0
                ? "text-emerald-700"
                : financeTotals.scrims < 0
                  ? "text-red-600"
                  : "text-zinc-950"
            }`}
          >
            {formatInr(financeTotals.scrims)}
          </p>
        </div>

        <div className="rounded-2xl bg-white px-2.5 py-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
          <p className="text-[10px] font-medium text-zinc-400 truncate">
            Distributed
          </p>
          <p className="text-sm font-semibold tabular-nums tracking-tight mt-0.5 truncate text-zinc-950">
            {formatInr(financeTotals.distributed)}
          </p>
        </div>
      </section>

      {/* Today's Screenshots */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-medium text-zinc-500">
            Today · {formatShortDate(data.today)}
          </h2>
          <span className="text-[11px] text-zinc-400 tabular-nums">
            {data.todayUploads.length}
          </span>
        </div>

        {groupedUploads.length === 0 ? (
          <div className="rounded-2xl bg-white p-7 text-center text-xs text-zinc-400 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
            No screenshots yet today.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 pt-3 pr-2.5">
            {groupedUploads.map((group) => {
              const front = group.uploads[0];
              const count = group.uploads.length;
              const backTwo = group.uploads[2];
              const backOne = group.uploads[1];
              const displayName =
                group.player?.ign || group.player?.name || "Player";

              return (
                <button
                  key={group.playerKey}
                  type="button"
                  onClick={() => setSelectedUpload(front)}
                  aria-label={`${displayName}: ${count} screenshot${count === 1 ? "" : "s"}`}
                  className="group relative aspect-square w-full cursor-pointer text-left focus:outline-none"
                >
                  {/* 3rd card peeking behind */}
                  {backTwo && (
                    <div className="absolute inset-0 rounded-2xl overflow-hidden bg-zinc-200 ring-1 ring-white/90 shadow-[0_3px_10px_rgba(9,9,11,0.12)] origin-center translate-x-[10px] -translate-y-[10px] rotate-[3deg] scale-[0.96] opacity-75 transition-all duration-300 ease-out group-hover:translate-x-[16px] group-hover:-translate-y-[15px] group-hover:rotate-[6deg] group-hover:opacity-90 pointer-events-none">
                      <img
                        src={backTwo.public_url}
                        alt=""
                        loading="lazy"
                        aria-hidden="true"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  {/* 2nd card peeking behind */}
                  {backOne && (
                    <div className="absolute inset-0 rounded-2xl overflow-hidden bg-zinc-200 ring-1 ring-white/90 shadow-[0_3px_10px_rgba(9,9,11,0.12)] origin-center translate-x-[5px] -translate-y-[5px] rotate-[1.5deg] scale-[0.98] opacity-90 transition-all duration-300 ease-out group-hover:translate-x-[9px] group-hover:-translate-y-[8px] group-hover:rotate-[3deg] group-hover:opacity-100 pointer-events-none">
                      <img
                        src={backOne.public_url}
                        alt=""
                        loading="lazy"
                        aria-hidden="true"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  {/* Front card */}
                  <div
                    className={`relative z-10 w-full h-full rounded-2xl overflow-hidden bg-zinc-200 shadow-[0_4px_14px_rgba(9,9,11,0.12)] ring-1 ring-white/70 transition-all duration-300 ease-out group-active:scale-[0.97] ${
                      count > 1
                        ? "group-hover:-translate-x-[2px] group-hover:translate-y-[2px] group-hover:-rotate-[1deg]"
                        : ""
                    }`}
                  >
                    <img
                      src={front.public_url}
                      alt={displayName}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />

                    {count > 1 && (
                      <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white text-[10px] font-semibold tabular-nums leading-none">
                        <Layers className="w-2.5 h-2.5" />
                        {count}
                      </span>
                    )}

                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-2.5 pt-7 pb-2">
                      <p className="text-xs font-semibold text-white truncate leading-tight">
                        {displayName}
                      </p>
                      {group.player?.name &&
                        group.player.name !== group.player.ign && (
                          <p className="text-[10px] text-white/75 truncate leading-tight mt-0.5">
                            {group.player.name}
                          </p>
                        )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Subtle footer link for saved Monthly JSON */}
      <div className="pt-1 flex items-center justify-center gap-2.5 text-[11px] text-zinc-400">
        <span>{data.settings.team_name}</span>
        <span>·</span>
        <a
          href={`/api/overviews?month=${encodeURIComponent(data.month)}&download=1`}
          className="hover:text-zinc-700 underline underline-offset-2"
        >
          Monthly JSON
        </a>
      </div>

      {showScrimsReport && (
        <ScrimsReportDrawer
          days={scrimsReportDays}
          total={financeTotals.scrims}
          onClose={() => setShowScrimsReport(false)}
        />
      )}

      {selectedUpload && (
        <ExifSheet
          upload={selectedUpload}
          siblings={selectedSiblings}
          onSelectUpload={setSelectedUpload}
          isDuplicate={(hashCounts.get(selectedUpload.sha256_hash) || 0) > 1}
          onClose={() => setSelectedUpload(null)}
        />
      )}
    </div>
  );
}
