"use client";

export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB raw input
const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 0.82;

export function isAllowedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith("image/")) {
    return [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/heic",
      "image/heif",
    ].includes(file.type.toLowerCase());
  }
  return /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image file. Try JPEG, PNG, or WebP."));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mimeType, quality));
}

export interface OptimizedImageResult {
  file: File;
  previewUrl: string;
  originalWidth: number;
  originalHeight: number;
  optimizedWidth: number;
  optimizedHeight: number;
  optimizedSizeBytes: number;
  mimeType: string;
}

/**
 * Resizes & compresses an Android/desktop image to max 1600px WebP (or JPEG fallback)
 * so uploads stay fast and lightweight on mobile connections.
 * Call `extractExifFromFile(rawFile)` BEFORE this so original EXIF is preserved.
 */
export async function optimizeImageForUpload(
  rawFile: File,
): Promise<OptimizedImageResult> {
  const img = await loadImage(rawFile);
  const originalWidth = img.naturalWidth;
  const originalHeight = img.naturalHeight;

  // Preserve animated GIFs untouched if already under 4 MB
  if (rawFile.type === "image/gif" && rawFile.size <= 4 * 1024 * 1024) {
    return {
      file: rawFile,
      previewUrl: URL.createObjectURL(rawFile),
      originalWidth,
      originalHeight,
      optimizedWidth: originalWidth,
      optimizedHeight: originalHeight,
      optimizedSizeBytes: rawFile.size,
      mimeType: "image/gif",
    };
  }

  let width = originalWidth;
  let height = originalHeight;
  const longest = Math.max(width, height);
  if (longest > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / longest;
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser canvas unavailable for image optimization.");
  }

  ctx.drawImage(img, 0, 0, width, height);

  let blob = await canvasToBlob(canvas, "image/webp", WEBP_QUALITY);
  let mimeType = "image/webp";
  let ext = "webp";

  if (!blob || blob.type !== "image/webp") {
    blob = await canvasToBlob(canvas, "image/jpeg", 0.84);
    mimeType = "image/jpeg";
    ext = "jpg";
  }

  if (!blob) {
    throw new Error("Failed to compress image.");
  }

  // If the original JPEG/PNG/WebP is already smaller & within bounds, keep it
  const canKeepOriginal =
    longest <= MAX_DIMENSION &&
    ["image/jpeg", "image/png", "image/webp"].includes(rawFile.type) &&
    rawFile.size <= blob.size;

  const finalBlob: Blob = canKeepOriginal ? rawFile : blob;
  const finalMime = canKeepOriginal ? rawFile.type : mimeType;
  const finalExt = canKeepOriginal
    ? rawFile.type.split("/")[1]?.replace("jpeg", "jpg") || ext
    : ext;
  const baseName = rawFile.name.replace(/\.[^.]+$/, "") || "drill";
  const finalFile = new File([finalBlob], `${baseName}.${finalExt}`, {
    type: finalMime,
  });

  return {
    file: finalFile,
    previewUrl: URL.createObjectURL(finalFile),
    originalWidth,
    originalHeight,
    optimizedWidth: width,
    optimizedHeight: height,
    optimizedSizeBytes: finalFile.size,
    mimeType: finalMime,
  };
}
