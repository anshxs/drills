"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Info,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { formatBytes, formatDateTimeIst, formatShortDate } from "@/lib/dates";
import type { DrillUpload } from "@/lib/types";

export function ExifMatchBadge({
  status,
  compact = false,
}: {
  status: DrillUpload["date_match_status"];
  compact?: boolean;
}) {
  if (status === "matched") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        {compact ? "EXIF OK" : "Date Matched"}
      </span>
    );
  }
  if (status === "mismatch") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
        <AlertTriangle className="w-3 h-3 shrink-0" />
        {compact ? "Old Date" : "Date Mismatch"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-600 text-[10px] font-semibold">
      <HelpCircle className="w-3 h-3 shrink-0" />
      {compact ? "No EXIF" : "No EXIF Date"}
    </span>
  );
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

export default function ExifSheet({
  upload,
  siblings,
  onSelectUpload,
  isDuplicate = false,
  canDelete = false,
  deleting = false,
  onDelete,
  onClose,
}: {
  upload: DrillUpload;
  siblings?: DrillUpload[];
  onSelectUpload?: (upload: DrillUpload) => void;
  isDuplicate?: boolean;
  canDelete?: boolean;
  deleting?: boolean;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  // Touch & pointer gesture refs (pinch-to-zoom + drag-to-pan)
  const dragRef = useRef<{
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
  } | null>(null);
  const lastTapRef = useRef<number>(0);

  const currentIndex =
    siblings && siblings.length > 1
      ? siblings.findIndex((s) => s.id === upload.id)
      : -1;
  const hasGallery = Boolean(siblings && siblings.length > 1 && onSelectUpload && currentIndex >= 0);

  const goToSibling = (next: DrillUpload) => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    onSelectUpload?.(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (!hasGallery || !siblings) return;
      if (e.key === "ArrowLeft") {
        const prevIdx = (currentIndex - 1 + siblings.length) % siblings.length;
        setScale(1);
        setOffset({ x: 0, y: 0 });
        onSelectUpload?.(siblings[prevIdx]);
      } else if (e.key === "ArrowRight") {
        const nextIdx = (currentIndex + 1) % siblings.length;
        setScale(1);
        setOffset({ x: 0, y: 0 });
        onSelectUpload?.(siblings[nextIdx]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, hasGallery, siblings, currentIndex, onSelectUpload]);

  const clampScale = (s: number) =>
    Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(s.toFixed(2))));

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const stepZoom = (delta: number) => {
    setScale((prev) => {
      const next = clampScale(prev + delta);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handleToggleDoubleTap = () => {
    if (scale > 1.05) {
      resetZoom();
    } else {
      setScale(2.5);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    stepZoom(delta);
  };

  const getTouchDist = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      pinchRef.current = {
        startDist: getTouchDist(e.touches),
        startScale: scale,
      };
      dragRef.current = null;
      setIsInteracting(true);
      return;
    }

    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        handleToggleDoubleTap();
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;

      if (scale > 1) {
        dragRef.current = {
          startX: e.touches[0].clientX,
          startY: e.touches[0].clientY,
          baseX: offset.x,
          baseY: offset.y,
        };
        setIsInteracting(true);
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      e.preventDefault();
      const dist = getTouchDist(e.touches);
      const next = clampScale(
        (dist / Math.max(1, pinchRef.current.startDist)) *
          pinchRef.current.startScale,
      );
      setScale(next);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return;
    }

    if (e.touches.length === 1 && dragRef.current && scale > 1) {
      e.preventDefault();
      setOffset({
        x: dragRef.current.baseX + (e.touches[0].clientX - dragRef.current.startX),
        y: dragRef.current.baseY + (e.touches[0].clientY - dragRef.current.startY),
      });
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
    dragRef.current = null;
    setIsInteracting(false);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (scale <= 1) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      baseX: offset.x,
      baseY: offset.y,
    };
    setIsInteracting(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current || scale <= 1) return;
    setOffset({
      x: dragRef.current.baseX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.baseY + (e.clientY - dragRef.current.startY),
    });
  };

  const handleMouseUp = () => {
    dragRef.current = null;
    setIsInteracting(false);
  };

  const exifEntries = Object.entries(upload.exif_details || {}).filter(
    ([, v]) => v !== null && v !== undefined && v !== "",
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5">
      <div
        className="fixed inset-0 bg-zinc-950/65 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Floating Zoomable Screenshot Window */}
      <div className="relative z-10 w-full max-w-2xl h-[88dvh] max-h-[780px] bg-white rounded-[26px] overflow-hidden flex flex-col shadow-2xl border border-zinc-200/50">
        {/* Top bar */}
        <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between gap-2 shrink-0 bg-white">
          <div className="min-w-0">
            <p className="text-sm font-bold text-zinc-950 truncate">
              {upload.player?.ign || upload.player?.name || "Screenshot"}
              {hasGallery && siblings && (
                <span className="ml-1.5 text-xs font-medium text-zinc-400 tabular-nums">
                  {currentIndex + 1}/{siblings.length}
                </span>
              )}
            </p>
            <p className="text-[11px] text-zinc-500 truncate">
              {formatShortDate(upload.drill_date)}
              {upload.exif_created_at
                ? ` · Created ${formatDateTimeIst(upload.exif_created_at)}`
                : ""}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                showInfo
                  ? "bg-zinc-950 text-white"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
              }`}
            >
              <Info className="w-3.5 h-3.5" />
              EXIF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Zoom Stage */}
        <div
          className={`flex-1 bg-zinc-950 relative overflow-hidden flex items-center justify-center select-none touch-none ${
            scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"
          }`}
          onWheel={handleWheel}
          onDoubleClick={handleToggleDoubleTap}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          <img
            src={upload.public_url}
            alt={upload.caption || upload.player?.ign || "Drill screenshot"}
            draggable={false}
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
              transformOrigin: "center center",
              transition: isInteracting ? "none" : "transform 160ms ease-out",
            }}
            className="max-w-full max-h-full object-contain pointer-events-none"
          />

          {hasGallery && siblings && (
            <>
              <button
                type="button"
                aria-label="Previous screenshot"
                onClick={(e) => {
                  e.stopPropagation();
                  const prevIdx = (currentIndex - 1 + siblings.length) % siblings.length;
                  goToSibling(siblings[prevIdx]);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-zinc-900/75 hover:bg-zinc-900 text-white backdrop-blur-sm flex items-center justify-center cursor-pointer transition active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next screenshot"
                onClick={(e) => {
                  e.stopPropagation();
                  const nextIdx = (currentIndex + 1) % siblings.length;
                  goToSibling(siblings[nextIdx]);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-zinc-900/75 hover:bg-zinc-900 text-white backdrop-blur-sm flex items-center justify-center cursor-pointer transition active:scale-95"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Floating Zoom Controls */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 p-1 rounded-full bg-zinc-900/85 backdrop-blur-md border border-white/10 text-white shadow-lg">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                stepZoom(-0.5);
              }}
              aria-label="Zoom out"
              disabled={scale <= MIN_SCALE}
              className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetZoom();
              }}
              className="px-2.5 text-[11px] font-mono font-bold tabular-nums cursor-pointer"
              title="Reset zoom"
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                stepZoom(0.5);
              }}
              aria-label="Zoom in"
              disabled={scale >= MAX_SCALE}
              className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {scale > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  resetZoom();
                }}
                aria-label="Reset zoom"
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Compact thumbnail strip when viewing a player's stacked screenshots */}
        {hasGallery && siblings && (
          <div className="px-3 py-2 border-t border-zinc-100 bg-white flex items-center justify-center gap-1.5 overflow-x-auto shrink-0">
            {siblings.map((s, idx) => {
              const active = s.id === upload.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goToSibling(s)}
                  aria-label={`Screenshot ${idx + 1}`}
                  className={`relative w-11 h-11 rounded-lg overflow-hidden shrink-0 cursor-pointer transition ${
                    active
                      ? "ring-2 ring-zinc-950 scale-105"
                      : "opacity-60 hover:opacity-100"
                  }`}
                >
                  <img
                    src={s.public_url}
                    alt={`Shot ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Collapsible EXIF Details Panel */}
        {showInfo && (
          <div className="max-h-[42dvh] overflow-y-auto border-t border-zinc-200 bg-white p-4 space-y-3 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <ExifMatchBadge status={upload.date_match_status} />
              {isDuplicate && (
                <span className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
                  Duplicate SHA-256
                </span>
              )}
              {upload.is_approved && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                  Approved
                </span>
              )}
              {upload.exif_gps_present && (
                <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 text-[10px] font-semibold">
                  GPS stripped
                </span>
              )}
            </div>

            {upload.caption && (
              <p className="text-xs text-zinc-700 bg-zinc-50 rounded-xl px-3 py-2">
                {upload.caption}
              </p>
            )}

            <div className="rounded-xl border border-zinc-200/80 divide-y divide-zinc-100 text-xs">
              <div className="px-3 py-2 flex justify-between gap-3">
                <span className="text-zinc-500">Created (EXIF)</span>
                <span className="font-medium text-zinc-900 text-right">
                  {upload.exif_created_at
                    ? formatDateTimeIst(upload.exif_created_at)
                    : "Not embedded"}
                </span>
              </div>
              <div className="px-3 py-2 flex justify-between gap-3">
                <span className="text-zinc-500">Uploaded</span>
                <span className="font-medium text-zinc-900 text-right">
                  {formatDateTimeIst(upload.created_at)}
                </span>
              </div>
              <div className="px-3 py-2 flex justify-between gap-3">
                <span className="text-zinc-500">Device</span>
                <span className="font-medium text-zinc-900 text-right truncate max-w-[210px]">
                  {upload.exif_device || "—"}
                </span>
              </div>
              <div className="px-3 py-2 flex justify-between gap-3">
                <span className="text-zinc-500">Software</span>
                <span className="font-medium text-zinc-900 text-right truncate max-w-[210px]">
                  {upload.exif_software || "—"}
                </span>
              </div>
              <div className="px-3 py-2 flex justify-between gap-3">
                <span className="text-zinc-500">Size</span>
                <span className="font-mono text-zinc-900 text-right">
                  {formatBytes(upload.original_size_bytes)} →{" "}
                  {formatBytes(upload.optimized_size_bytes)}
                </span>
              </div>
              <div className="px-3 py-2 flex justify-between gap-3">
                <span className="text-zinc-500">Resolution</span>
                <span className="font-mono text-zinc-900 text-right">
                  {upload.original_width && upload.original_height
                    ? `${upload.original_width}×${upload.original_height}`
                    : "—"}
                </span>
              </div>
              {exifEntries.map(([k, v]) => (
                <div key={k} className="px-3 py-1.5 flex justify-between gap-3">
                  <span className="text-zinc-500 truncate">{k}</span>
                  <span className="font-mono text-[11px] text-zinc-900 text-right truncate max-w-[200px]">
                    {String(v)}
                  </span>
                </div>
              ))}
            </div>

            {canDelete && onDelete && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => onDelete(upload.id)}
                className="w-full py-2.5 rounded-full bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleting ? "Deleting..." : "Delete Image"}
              </button>
            )}
          </div>
        )}

        {/* Quick delete footer when EXIF drawer is closed & user is authorized */}
        {!showInfo && canDelete && onDelete && (
          <div className="px-4 py-2.5 border-t border-zinc-100 bg-white flex justify-end shrink-0">
            <button
              type="button"
              disabled={deleting}
              onClick={() => onDelete(upload.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deleting ? "Deleting..." : "Delete"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
