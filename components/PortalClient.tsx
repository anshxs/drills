"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  Save,
  Trash2,
  Upload,
  UserCog,
  X,
} from "lucide-react";
import { formatBytes, formatDateTimeIst, formatShortDate, getTodayIst } from "@/lib/dates";
import { extractExifFromFile } from "@/lib/exif";
import {
  MAX_RAW_IMAGE_BYTES,
  isAllowedImageFile,
  optimizeImageForUpload,
} from "@/lib/image-optimize";
import type {
  DrillUpload,
  ExtractedExifPayload,
  PrivatePlayer,
} from "@/lib/types";
import ExifSheet, { ExifMatchBadge } from "./ExifSheet";
import SetupNotice from "./SetupNotice";

function PlayerAvatar({
  url,
  label,
}: {
  url: string | null;
  label: string;
}) {
  const [broken, setBroken] = useState(false);
  const initial = (label.trim()[0] || "P").toUpperCase();
  const safeUrl = url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null;

  if (safeUrl && !broken) {
    return (
      <img
        src={safeUrl}
        alt={label}
        onError={() => setBroken(true)}
        className="w-9 h-9 rounded-full object-cover object-top bg-zinc-100 shrink-0"
      />
    );
  }

  return (
    <div className="w-9 h-9 rounded-full bg-zinc-950 text-white flex items-center justify-center text-xs font-bold shrink-0">
      {initial}
    </div>
  );
}

interface QueuedImage {
  localId: string;
  optimizedFile: File;
  previewUrl: string;
  optimizedWidth: number;
  optimizedHeight: number;
  optimizedSizeBytes: number;
  exif: ExtractedExifPayload;
  caption: string;
}

interface PortalMeResponse {
  ok: boolean;
  authenticated: boolean;
  today?: string;
  month?: string;
  dailyLimit?: number;
  todayCount?: number;
  remainingToday?: number;
  monthCount?: number;
  player?: PrivatePlayer;
  uploads?: DrillUpload[];
  error?: string;
}

export default function PortalClient({
  configured,
  setupError,
}: {
  configured: boolean;
  setupError: string | null;
}) {
  const router = useRouter();
  const [checking, setChecking] = useState(configured);
  const [player, setPlayer] = useState<PrivatePlayer | null>(null);
  const [uploads, setUploads] = useState<DrillUpload[]>([]);
  const [today, setToday] = useState(getTodayIst());
  const [dailyLimit, setDailyLimit] = useState(5);
  const [todayCount, setTodayCount] = useState(0);
  const [remainingToday, setRemainingToday] = useState(5);

  // Login state (single clean PIN screen — opens player portal OR hidden admin if ADMIN_PIN entered)
  const [loginPin, setLoginPin] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  // Portal UI state
  const [tab, setTab] = useState<"upload" | "profile">("upload");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Upload queue
  const [queue, setQueue] = useState<QueuedImage[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedUpload, setSelectedUpload] = useState<DrillUpload | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<QueuedImage[]>([]);

  // Profile form state (players can only edit uid, address, bio, and PIN)
  const [uid, setUid] = useState("");
  const [address, setAddress] = useState("");
  const [bio, setBio] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const hydrateProfileForm = (p: PrivatePlayer) => {
    setUid(p.uid || "");
    setAddress(p.address || "");
    setBio(p.bio || "");
  };

  const fetchMe = useCallback(async () => {
    if (!configured) {
      setChecking(false);
      return;
    }
    try {
      const res = await fetch("/api/portal/me", { cache: "no-store" });
      const json = (await res.json()) as PortalMeResponse;
      if (json.ok && json.authenticated && json.player) {
        setPlayer(json.player);
        hydrateProfileForm(json.player);
        setUploads(json.uploads || []);
        if (json.today) setToday(json.today);
        if (typeof json.dailyLimit === "number") setDailyLimit(json.dailyLimit);
        if (typeof json.todayCount === "number") setTodayCount(json.todayCount);
        if (typeof json.remainingToday === "number") {
          setRemainingToday(json.remainingToday);
        }
      } else {
        setPlayer(null);
      }
    } catch {
      setPlayer(null);
    } finally {
      setChecking(false);
    }
  }, [configured]);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    const controller = new AbortController();

    fetch("/api/portal/me", { cache: "no-store", signal: controller.signal })
      .then((res) => res.json() as Promise<PortalMeResponse>)
      .then((json) => {
        if (!active) return;
        if (json.ok && json.authenticated && json.player) {
          setPlayer(json.player);
          hydrateProfileForm(json.player);
          setUploads(json.uploads || []);
          if (json.today) setToday(json.today);
          if (typeof json.dailyLimit === "number") setDailyLimit(json.dailyLimit);
          if (typeof json.todayCount === "number") setTodayCount(json.todayCount);
          if (typeof json.remainingToday === "number") {
            setRemainingToday(json.remainingToday);
          }
        } else {
          setPlayer(null);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) setPlayer(null);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [configured]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    return () => {
      for (const item of queueRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/portal/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: loginPin.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Invalid PIN");
      }
      setLoginPin("");
      if (json.role === "admin" && json.redirect) {
        router.push(json.redirect);
        router.refresh();
        return;
      }
      setChecking(true);
      await fetchMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/portal/logout", { method: "POST" });
    setPlayer(null);
    setUploads([]);
    setQueue((prev) => {
      prev.forEach((x) => URL.revokeObjectURL(x.previewUrl));
      return [];
    });
    setNotice("Signed out of player portal.");
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setNotice(null);

    const slotsLeft = Math.max(0, remainingToday - queue.length);
    if (slotsLeft <= 0) {
      setError(`Daily limit reached (${dailyLimit} images max per day).`);
      return;
    }

    const chosen = Array.from(fileList);
    if (chosen.length > slotsLeft) {
      setError(
        `Only ${slotsLeft} slot${slotsLeft === 1 ? "" : "s"} remaining today. Processing the first ${slotsLeft}.`,
      );
    }

    const toProcess = chosen.slice(0, slotsLeft);
    setPreparing(true);
    try {
      const nextItems: QueuedImage[] = [];
      for (const rawFile of toProcess) {
        if (!isAllowedImageFile(rawFile)) {
          setError(`Skipped "${rawFile.name}" — only image files are allowed.`);
          continue;
        }
        if (rawFile.size > MAX_RAW_IMAGE_BYTES) {
          setError(`Skipped "${rawFile.name}" — max raw file size is 15 MB.`);
          continue;
        }

        // Optimize image AND extract EXIF from raw original BEFORE canvas strips tags
        const optimized = await optimizeImageForUpload(rawFile);
        const exif = await extractExifFromFile(rawFile, today, {
          width: optimized.originalWidth,
          height: optimized.originalHeight,
        });

        nextItems.push({
          localId: crypto.randomUUID(),
          optimizedFile: optimized.file,
          previewUrl: optimized.previewUrl,
          optimizedWidth: optimized.optimizedWidth,
          optimizedHeight: optimized.optimizedHeight,
          optimizedSizeBytes: optimized.optimizedSizeBytes,
          exif,
          caption: "",
        });
      }

      if (nextItems.length > 0) {
        setQueue((prev) => [...prev, ...nextItems]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to prepare image.");
    } finally {
      setPreparing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeQueued = (localId: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleUploadAll = async () => {
    if (queue.length === 0) return;
    setUploading(true);
    setError(null);
    setNotice(null);

    let successCount = 0;
    const failed: QueuedImage[] = [];

    for (const item of queue) {
      try {
        const fd = new FormData();
        fd.append("file", item.optimizedFile);
        fd.append(
          "metadata",
          JSON.stringify({
            drill_date: today,
            caption: item.caption.trim() || null,
            original_filename: item.exif.original_filename,
            original_size_bytes: item.exif.original_size_bytes,
            original_width: item.exif.original_width,
            original_height: item.exif.original_height,
            optimized_width: item.optimizedWidth,
            optimized_height: item.optimizedHeight,
            exif_created_at: item.exif.exif_created_at,
            exif_modified_at: item.exif.exif_modified_at,
            exif_device: item.exif.exif_device,
            exif_software: item.exif.exif_software,
            exif_camera_settings: item.exif.exif_camera_settings,
            exif_gps_present: item.exif.exif_gps_present,
            exif_details: item.exif.exif_details,
            sha256_hash: item.exif.sha256_hash,
          }),
        );

        const res = await fetch("/api/portal/uploads", {
          method: "POST",
          body: fd,
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error || "Upload failed");
        }
        URL.revokeObjectURL(item.previewUrl);
        successCount += 1;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Some uploads failed.");
        failed.push(item);
      }
    }

    setQueue(failed);
    if (successCount > 0) {
      setNotice(
        `Uploaded ${successCount} drill image${successCount === 1 ? "" : "s"} with EXIF verification!`,
      );
      await fetchMe();
    }
    setUploading(false);
  };

  const handleDeleteUpload = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/portal/uploads/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Delete failed");
      }
      setSelectedUpload(null);
      setNotice("Drill image deleted.");
      await fetchMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete image.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/portal/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid,
          address,
          bio,
          ...(newPin.trim()
            ? { currentPin: currentPin.trim(), newPin: newPin.trim() }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to save profile.");
      }
      setPlayer(json.player);
      hydrateProfileForm(json.player);
      setCurrentPin("");
      setNewPin("");
      setNotice("Profile saved successfully!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSavingProfile(false);
    }
  };

  if (!configured || setupError) {
    return (
      <div className="space-y-4">
        <SetupNotice setupError={setupError} />
      </div>
    );
  }

  if (checking) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
        <p className="text-[11px] text-zinc-400">Loading…</p>
      </div>
    );
  }

  // Ultra-minimal borderless PIN Unlock Screen (zero mention of admin)
  if (!player) {
    return (
      <div className="pt-2 space-y-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950 transition px-0.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </Link>

        <div className="rounded-2xl bg-white p-5 shadow-[0_1px_2px_rgba(9,9,11,0.035)] space-y-4">
          <div className="flex flex-col items-center text-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-zinc-950 text-white flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-zinc-950">
                Enter PIN
              </h1>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Upload today&apos;s drills or edit your profile
              </p>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 bg-red-50 text-red-700 px-3 py-2 rounded-xl text-[11px] font-medium">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-3 py-2 rounded-xl text-[11px] font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3">
            <input
              id="portal-pin"
              type="password"
              inputMode="numeric"
              autoFocus
              autoComplete="current-password"
              value={loginPin}
              onChange={(e) => setLoginPin(e.target.value.replace(/\s/g, "").slice(0, 32))}
              placeholder="••••"
              required
              className="w-full h-12 px-4 rounded-xl bg-zinc-100 text-center text-2xl font-mono font-semibold tracking-[0.45em] text-zinc-950 placeholder:text-zinc-400 focus:outline-none transition"
            />

            <button
              type="submit"
              disabled={loggingIn || loginPin.length < 4}
              className="w-full h-10 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
            >
              {loggingIn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{loggingIn ? "Checking…" : "Continue"}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const quotaStops = Array.from({ length: dailyLimit }, (_, i) => {
    const color =
      i < todayCount
        ? "#a7f3d0" // emerald-200 uploaded
        : i < todayCount + queue.length
          ? "#18181b" // zinc-900 queued
          : "#f4f4f5"; // zinc-100 remaining
    const start = (i / dailyLimit) * 100;
    const end = ((i + 1) / dailyLimit) * 100;
    return `${color} ${start}% ${end}%`;
  });
  const quotaGradient = `linear-gradient(to right, ${quotaStops.join(", ")})`;

  return (
    <div className="space-y-3 pb-8">
      <div className="flex items-center justify-between px-0.5">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer transition"
        >
          <LogOut className="w-3 h-3" />
          Sign out
        </button>
      </div>

      {/* Compact Player Bar */}
      <div className="rounded-2xl bg-white p-3 flex items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <PlayerAvatar
            key={player.avatar_url || player.id}
            url={player.avatar_url}
            label={player.ign || player.name}
          />
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-zinc-950 truncate leading-tight">
              {player.ign}
            </h1>
            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
              {player.name} · {player.role}
            </p>
          </div>
        </div>

        <span className="px-2.5 py-1 rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-700 tabular-nums shrink-0">
          {todayCount}/{dailyLimit}
        </span>
      </div>

      {/* Minimal Mode Switcher */}
      <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-200/70 gap-0.5">
        <button
          type="button"
          onClick={() => setTab("upload")}
          className={`h-8 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${tab === "upload" ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(9,9,11,0.05)]" : "text-zinc-500"
            }`}
        >
          <Upload className="w-3 h-3" />
          Upload ({remainingToday} left)
        </button>
        <button
          type="button"
          onClick={() => setTab("profile")}
          className={`h-8 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${tab === "profile" ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(9,9,11,0.05)]" : "text-zinc-500"
            }`}
        >
          <UserCog className="w-3 h-3" />
          Profile
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-50 text-red-700 px-3 py-2 rounded-xl text-[11px] font-medium">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-3 py-2 rounded-xl text-[11px] font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Upload Tab */}
      {tab === "upload" && (
        <div className="space-y-3">
          <div className="rounded-2xl bg-white p-3.5 space-y-3 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-500">
                {formatShortDate(today)} · max {dailyLimit}/day
              </span>
              <span className="font-semibold text-zinc-900 tabular-nums">
                {todayCount + queue.length}/{dailyLimit}
              </span>
            </div>

            {/* Seamless single-pass gradient 5-slice quota bar */}
            <div
              className="h-2 w-full rounded-full overflow-hidden"
              style={{ backgroundImage: quotaGradient }}
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
              multiple
              disabled={preparing || uploading || remainingToday - queue.length <= 0}
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />

            <button
              type="button"
              disabled={preparing || uploading || remainingToday - queue.length <= 0}
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-6 px-4 rounded-xl bg-zinc-50 hover:bg-zinc-100 disabled:opacity-45 flex flex-col items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.99]"
            >
              {preparing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin text-zinc-600" />
                  <span className="text-xs font-medium text-zinc-700">
                    Reading EXIF &amp; optimizing…
                  </span>
                </>
              ) : (
                <>
                  <div className="w-9 h-9 rounded-xl bg-white flex items-center justify-center shadow-[0_1px_2px_rgba(9,9,11,0.05)]">
                    <ImagePlus className="w-4 h-4 text-zinc-800" />
                  </div>
                  <span className="text-xs font-semibold text-zinc-950">
                    {remainingToday - queue.length > 0
                      ? `Pick images (${remainingToday - queue.length} left)`
                      : "Daily limit reached"}
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    Images only · auto-compressed · EXIF saved
                  </span>
                </>
              )}
            </button>

            {/* Staged queue */}
            {queue.length > 0 && (
              <div className="space-y-2">
                {queue.map((item) => {
                  const savedPct =
                    item.exif.original_size_bytes > 0
                      ? Math.max(
                        0,
                        Math.round(
                          ((item.exif.original_size_bytes -
                            item.optimizedSizeBytes) /
                            item.exif.original_size_bytes) *
                          100,
                        ),
                      )
                      : 0;

                  return (
                    <div
                      key={item.localId}
                      className="p-2.5 rounded-xl bg-zinc-50 flex gap-2.5"
                    >
                      <img
                        src={item.previewUrl}
                        alt="Queued drill"
                        className="w-16 h-16 rounded-lg object-cover bg-zinc-200 shrink-0"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <ExifMatchBadge status={item.exif.date_match_status} compact />
                            {savedPct > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[9px] font-semibold">
                                −{savedPct}%
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeQueued(item.localId)}
                            className="p-1 rounded-full hover:bg-zinc-200 text-zinc-400 cursor-pointer"
                            aria-label="Remove image"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>

                        <p className="text-[10px] text-zinc-600 truncate">
                          {item.exif.exif_created_at
                            ? formatDateTimeIst(item.exif.exif_created_at)
                            : "No EXIF date"}
                          {" · "}
                          {formatBytes(item.exif.original_size_bytes)} →{" "}
                          {formatBytes(item.optimizedSizeBytes)}
                        </p>
                        <input
                          type="text"
                          value={item.caption}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((q) =>
                                q.localId === item.localId
                                  ? { ...q, caption: e.target.value }
                                  : q,
                              ),
                            )
                          }
                          placeholder="Optional note"
                          maxLength={200}
                          className="w-full px-2.5 py-1 rounded-lg bg-white text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                        />
                      </div>
                    </div>
                  );
                })}

                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleUploadAll()}
                  className="w-full h-10 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {uploading
                      ? "Uploading…"
                      : `Upload ${queue.length} image${queue.length === 1 ? "" : "s"}`}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Player's uploaded images */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-xs font-medium text-zinc-500">
                My Uploads
              </h3>
              <span className="text-[11px] text-zinc-400 tabular-nums">
                {uploads.length}
              </span>
            </div>

            {uploads.length === 0 ? (
              <div className="rounded-2xl bg-white p-6 text-center text-xs text-zinc-400 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
                No uploads yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {uploads.map((u) => (
                  <div
                    key={u.id}
                    className="group relative aspect-square rounded-2xl overflow-hidden bg-zinc-200 shadow-[0_1px_2px_rgba(9,9,11,0.04)]"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedUpload({ ...u, player })}
                      className="w-full h-full block cursor-pointer"
                    >
                      <img
                        src={u.public_url}
                        alt={u.caption || "Drill upload"}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </button>
                    <div className="absolute top-2 left-2 pointer-events-none">
                      <ExifMatchBadge status={u.date_match_status} compact />
                    </div>
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-2.5 pt-6 pb-2 flex items-end justify-between gap-2 pointer-events-none">
                      <span className="text-[11px] font-semibold text-white truncate">
                        {formatShortDate(u.drill_date)}
                      </span>
                      <button
                        type="button"
                        disabled={deletingId === u.id}
                        onClick={() => void handleDeleteUpload(u.id)}
                        className="pointer-events-auto p-1 rounded-full bg-black/40 hover:bg-red-600 text-white/90 cursor-pointer transition"
                        aria-label="Delete upload"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Profile Tab — only UID, Address, Bio & PIN are editable */}
      {tab === "profile" && (
        <form
          onSubmit={handleSaveProfile}
          className="rounded-2xl bg-white p-4 space-y-4 shadow-[0_1px_2px_rgba(9,9,11,0.035)]"
        >
          <div className="flex items-center gap-3">
            <PlayerAvatar
              key={`profile-${player.avatar_url || player.id}`}
              url={player.avatar_url}
              label={player.ign || player.name}
            />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-950 truncate">
                {player.ign}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                {player.name} · {player.role}
              </p>
            </div>
          </div>

          {/* Read-only player details */}
          <div className="rounded-xl bg-zinc-50 p-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <div>
              <p className="text-[10px] text-zinc-400">Name</p>
              <p className="font-medium text-zinc-900 truncate">{player.name}</p>
            </div>
            <div>
              <p className="text-[10px] text-zinc-400">IGN</p>
              <p className="font-medium text-zinc-900 truncate">{player.ign}</p>
            </div>
            <div>
              <p className="text-[10px] text-zinc-400">Role</p>
              <p className="font-medium text-zinc-900 truncate">{player.role}</p>
            </div>
            <div>
              <p className="text-[10px] text-zinc-400">Phone</p>
              <p className="font-medium text-zinc-900 truncate">{player.phone || "—"}</p>
            </div>
            <div className="col-span-2">
              <p className="text-[10px] text-zinc-400">Email</p>
              <p className="font-medium text-zinc-900 truncate">{player.email || "—"}</p>
            </div>
          </div>

          {/* Editable fields */}
          <div className="space-y-2.5 pt-1">
            <div className="space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                UID
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={uid}
                onChange={(e) => setUid(e.target.value)}
                placeholder="1234567890"
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-mono text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Bio
              </label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={240}
                placeholder="Short bio…"
                className="w-full px-3 py-2 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                <Lock className="w-3 h-3" />
                Address (Private)
              </label>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Your address…"
                className="w-full px-3 py-2 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>
          </div>

          {/* Optional PIN Change */}
          <div className="pt-3 border-t border-zinc-100 space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Change PIN (Optional)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="password"
                inputMode="numeric"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
                placeholder="Current"
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-mono text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <input
                type="password"
                inputMode="numeric"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
                placeholder="New (4–12)"
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-mono text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full h-10 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
          >
            {savingProfile ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{savingProfile ? "Saving…" : "Save Changes"}</span>
          </button>
        </form>
      )}

      {selectedUpload && (
        <ExifSheet
          upload={selectedUpload}
          canDelete
          deleting={deletingId === selectedUpload.id}
          onDelete={(id) => void handleDeleteUpload(id)}
          onClose={() => setSelectedUpload(null)}
        />
      )}
    </div>
  );
}
