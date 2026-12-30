"use client";

import exifr from "exifr";
import type { DateMatchStatus, ExtractedExifPayload } from "./types";
import { getTodayIst } from "./dates";

const ALLOWED_SAFE_KEYS = [
  "Make",
  "Model",
  "LensMake",
  "LensModel",
  "Software",
  "Creator",
  "Artist",
  "DateTimeOriginal",
  "CreateDate",
  "ModifyDate",
  "OffsetTimeOriginal",
  "ImageWidth",
  "ImageHeight",
  "ExifImageWidth",
  "ExifImageHeight",
  "Orientation",
  "ColorSpace",
  "ExposureTime",
  "FNumber",
  "ISO",
  "FocalLength",
  "FocalLengthIn35mmFormat",
  "Flash",
  "WhiteBalance",
  "ExposureMode",
  "MeteringMode",
  "FileSource",
  "SceneType",
  "DigitalZoomRatio",
  "Compression",
  "XResolution",
  "YResolution",
  "CreatorTool",
  "MimeType",
] as const;

function toIsoDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "string") {
    // Handle EXIF colon format: "2026:12:30 14:22:05"
    const normalized = value
      .trim()
      .replace(/^(\d{4}):(\d{2}):(\d{2}) /, "$1-$2-$3T");
    const dt = new Date(normalized);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  return null;
}

function sanitizeValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? Number(value.toFixed(4)) : null;
  }
  if (typeof value === "string") {
    return value.trim().slice(0, 140) || null;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 4).map(String).join(", ").slice(0, 140) || null;
  }
  return null;
}

function formatShutterSpeed(exposureTime: unknown): string | null {
  if (typeof exposureTime !== "number" || !Number.isFinite(exposureTime) || exposureTime <= 0) {
    return null;
  }
  if (exposureTime >= 1) return `${exposureTime.toFixed(1)}s`;
  return `1/${Math.round(1 / exposureTime)}s`;
}

function computeDateMatch(
  exifCreatedAt: string | null,
  drillDate: string,
): DateMatchStatus {
  if (!exifCreatedAt) return "missing";
  const exifDay = getTodayIst(new Date(exifCreatedAt));
  return exifDay === drillDate ? "matched" : "mismatch";
}

async function computeSha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Extracts compact, sanitized EXIF metadata directly from the original raw File
 * BEFORE client-side compression strips metadata tags.
 * Never exposes exact GPS coordinates publicly — only records `exif_gps_present`.
 */
export async function extractExifFromFile(
  file: File,
  drillDate: string,
  measuredDimensions?: { width: number; height: number } | null,
): Promise<ExtractedExifPayload> {
  const sha256_hash = await computeSha256(file);

  let parsed: Record<string, unknown> = {};
  let hasGps = false;
  try {
    const raw = (await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: true,
      iptc: true,
      xmp: true,
      jfif: true,
      translateKeys: true,
      translateValues: true,
      reviveValues: true,
      makerNote: false,
      userComment: false,
      icc: false,
    })) as Record<string, unknown> | undefined;

    if (raw && typeof raw === "object") {
      parsed = raw;
      hasGps =
        raw.latitude !== undefined ||
        raw.longitude !== undefined ||
        raw.GPSLatitude !== undefined;
    }
  } catch {
    parsed = {};
  }

  const exif_created_at =
    toIsoDate(parsed.DateTimeOriginal) ||
    toIsoDate(parsed.CreateDate) ||
    null;
  const exif_modified_at =
    toIsoDate(parsed.ModifyDate) ||
    (file.lastModified ? new Date(file.lastModified).toISOString() : null);

  const make = sanitizeValue(parsed.Make);
  const model = sanitizeValue(parsed.Model);
  const exif_device = [make, model]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .filter((v, i, arr) => i === 0 || !v.toLowerCase().includes(arr[0].toLowerCase()))
    .join(" ") || null;

  const exif_software =
    (sanitizeValue(parsed.Software) as string | null) ||
    (sanitizeValue(parsed.CreatorTool) as string | null) ||
    null;

  const settingsParts: string[] = [];
  if (typeof parsed.ISO === "number") settingsParts.push(`ISO ${parsed.ISO}`);
  if (typeof parsed.FNumber === "number") settingsParts.push(`f/${parsed.FNumber}`);
  const shutter = formatShutterSpeed(parsed.ExposureTime);
  if (shutter) settingsParts.push(shutter);
  if (typeof parsed.FocalLength === "number") {
    settingsParts.push(`${Math.round(parsed.FocalLength)}mm`);
  }
  const exif_camera_settings =
    settingsParts.length > 0 ? settingsParts.join(" · ") : null;

  const details: Record<string, string | number | boolean | null> = {};
  for (const key of ALLOWED_SAFE_KEYS) {
    if (key in parsed) {
      const cleaned = sanitizeValue(parsed[key]);
      if (cleaned !== null) {
        details[key] = cleaned;
      }
    }
  }

  // Add helpful file-level info for quick audit (no private GPS coords!)
  details.FileType = file.type || "image/*";
  if (file.lastModified) {
    details.FileLastModified = new Date(file.lastModified).toISOString();
  }
  details.GpsTagPresent = hasGps;
  if (measuredDimensions) {
    details.PixelDimensions = `${measuredDimensions.width} × ${measuredDimensions.height}`;
  }

  const origW =
    measuredDimensions?.width ||
    (typeof parsed.ExifImageWidth === "number" ? parsed.ExifImageWidth : null) ||
    (typeof parsed.ImageWidth === "number" ? parsed.ImageWidth : null);
  const origH =
    measuredDimensions?.height ||
    (typeof parsed.ExifImageHeight === "number" ? parsed.ExifImageHeight : null) ||
    (typeof parsed.ImageHeight === "number" ? parsed.ImageHeight : null);

  return {
    exif_created_at,
    exif_modified_at,
    exif_device,
    exif_software,
    exif_camera_settings,
    exif_gps_present: hasGps,
    exif_details: details,
    original_width: origW,
    original_height: origH,
    original_size_bytes: file.size,
    original_filename: file.name.slice(0, 120),
    sha256_hash,
    date_match_status: computeDateMatch(exif_created_at, drillDate),
  };
}
