"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mic, Upload } from "lucide-react";
import { formatShortDate, getTodayIst } from "@/lib/dates";

type SplashPhase = "hold" | "fly" | "done";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const todayLabel = formatShortDate(getTodayIst());

  const headerLogoRef = useRef<HTMLImageElement | null>(null);
  const splashLogoRef = useRef<HTMLImageElement | null>(null);
  const [phase, setPhase] = useState<SplashPhase>("hold");
  const [flyTransform, setFlyTransform] = useState<string>(
    "translate3d(0px, 0px, 0px) scale(1)",
  );

  useEffect(() => {
    let cancelled = false;
    let rafId: number | null = null;
    let startTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let finishTimer: ReturnType<typeof setTimeout> | null = null;
    let observer: MutationObserver | null = null;
    let started = false;
    const mountedAt = Date.now();
    const MIN_HOLD_MS = 220;
    const FLY_MS = 650;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const startFlight = () => {
      if (cancelled || started) return;
      started = true;
      observer?.disconnect();
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }

      const waitMore = Math.max(0, MIN_HOLD_MS - (Date.now() - mountedAt));
      startTimer = setTimeout(() => {
        if (cancelled) return;

        if (prefersReduced) {
          setPhase("fly");
          finishTimer = setTimeout(() => {
            if (!cancelled) setPhase("done");
          }, 180);
          return;
        }

        const headerEl = headerLogoRef.current;
        const splashEl = splashLogoRef.current;
        if (headerEl && splashEl) {
          const target = headerEl.getBoundingClientRect();
          const start = splashEl.getBoundingClientRect();
          if (start.height > 0 && target.height > 0) {
            const dx = target.left - start.left;
            const dy = target.top - start.top;
            const scale = target.height / start.height;
            setFlyTransform(`translate3d(${dx}px, ${dy}px, 0px) scale(${scale})`);
          }
        }

        rafId = requestAnimationFrame(() => {
          if (!cancelled) setPhase("fly");
        });

        finishTimer = setTimeout(() => {
          if (!cancelled) setPhase("done");
        }, FLY_MS + 40);
      }, waitMore);
    };

    const isLoadingActive = () =>
      Boolean(document.querySelector('[data-glenn-loading="true"]'));

    if (!isLoadingActive()) {
      startFlight();
    } else {
      observer = new MutationObserver(() => {
        if (!isLoadingActive()) startFlight();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      // Safety fallback in case streaming takes unusually long or gets interrupted
      fallbackTimer = setTimeout(startFlight, 8000);
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (startTimer) clearTimeout(startTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, []);

  return (
    <div className="min-h-dvh flex flex-col bg-[#f5f6f8] text-zinc-950">
      {/* Splash Overlay: white full-screen logo that flies to the top-left header logo */}
      {phase !== "done" && (
        <div
          aria-hidden="true"
          className={`fixed inset-0 z-50 flex items-center justify-center transition-opacity duration-500 ease-out ${
            phase === "fly" ? "pointer-events-none" : ""
          }`}
        >
          <div
            className={`absolute inset-0 bg-white transition-opacity duration-500 ease-out ${
              phase === "fly" ? "opacity-0" : "opacity-100"
            }`}
          />
          <img
            ref={splashLogoRef}
            src="/glenn-logo.svg"
            alt="Glenn Esports"
            style={{
              transform: phase === "fly" ? flyTransform : "translate3d(0px, 0px, 0px) scale(1)",
              transformOrigin: "top left",
              transition:
                phase === "fly"
                  ? "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)"
                  : "none",
            }}
            className={`relative z-10 h-9 w-auto object-contain will-change-transform ${
              phase === "hold" ? "animate-pulse" : ""
            }`}
          />
        </div>
      )}

      {/* Minimal Single-Row Header — zero nav tabs, zero visible admin link */}
      <header className="sticky top-0 z-30 bg-[#f5f6f8]/85 backdrop-blur-md">
        <div className="max-w-md mx-auto px-4 h-13 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2 min-w-0 shrink-0">
            <img
              ref={headerLogoRef}
              src="/glenn-logo.svg"
              alt="Glenn Esports"
              className={`h-4.5 w-auto object-contain ${
                phase === "done" ? "opacity-100" : "opacity-0"
              }`}
            />
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-medium text-zinc-600 tabular-nums">
              {todayLabel}
            </span>
            {pathname === "/" && (
              <>
                <a
                  href="https://www.glennesports.app/room/JnZfG28"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Voice room"
                  className="inline-flex items-center justify-center p-1.5 rounded-full bg-white hover:bg-zinc-100 active:scale-95 text-zinc-800 transition"
                >
                  <Mic className="w-3 h-3" />
                </a>
                <Link
                  href="/portal"
                  aria-label="Upload drills"
                  className="inline-flex items-center gap-1 px-1.5 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 active:scale-95 text-white text-[11px] font-semibold transition"
                >
                  <Upload className="w-3 h-3" />
                </Link>
              </>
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
