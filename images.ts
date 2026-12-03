import { Buffer } from "buffer";
import { createHash } from "crypto";
import fs from "fs/promises";
import { Image } from "nsh";
import process from "process";

/** File extensions treated as images when the clipboard holds a file (WeChat, Finder, browsers). */
const IMAGE_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
};

/** The largest image kept (fs `writeFile` takes at most 8 MiB). */
const MAX_BYTES = 8 * 1024 * 1024;

function extOf(path: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(path);
  return m ? m[1].toLowerCase() : "";
}

/** Whether a `file:` URL names an image file. */
export function isImageFile(url: string): boolean {
  return extOf(url) in IMAGE_EXT;
}

function fileUrlToPath(url: string): string {
  return decodeURIComponent(url.replace(/^file:\/\/(localhost)?/, ""));
}

function imagesDir(): string | null {
  return process.dataDir ? `${process.dataDir}/images` : null;
}

export interface SavedImage {
  /** `file:` URL of the copy in the app's data directory. */
  url: string;
  /** SHA-1 of the bytes, to tell images apart. */
  hash: string;
  size: { width: number; height: number };
}

/** Hash of the bytes, so the same picture copied twice is one entry. */
export function hashBytes(bytes: Uint8Array): string {
  return createHash("sha1").update(bytes).digest("hex");
}

/** Copies image bytes into the app's data directory, so they outlive the source (WeChat's temp files, clipboard urls). */
export async function saveImage(bytes: Uint8Array, ext: string, hash = hashBytes(bytes)): Promise<SavedImage | null> {
  const dir = imagesDir();
  if (!dir || bytes.length === 0 || bytes.length > MAX_BYTES) return null;
  await fs.mkdir(dir, { recursive: true });
  const path = `${dir}/${hash}.${ext in IMAGE_EXT ? ext : "png"}`;
  if (!(await fs.exists(path))) await fs.writeFile(path, bytes);
  const url = "file://" + path;
  const size = await Image.getSize(url).catch(() => ({ width: 0, height: 0 }));
  return { url, hash, size: { width: size.width, height: size.height } };
}

/** Reads an image file the clipboard pointed at and keeps a copy. */
export async function saveImageFile(fileUrl: string): Promise<SavedImage | null> {
  const bytes = await fs.readFile(fileUrlToPath(fileUrl));
  return saveImage(bytes, extOf(fileUrl));
}

/** A `data:` URL of a saved image, which `Clipboard.writeImage` takes. */
export async function imageDataUrl(url: string): Promise<string> {
  if (!url.startsWith("file:")) return url;
  const bytes = await fs.readFile(fileUrlToPath(url));
  const mime = IMAGE_EXT[extOf(url)] ?? "image/png";
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Deletes a saved image's file; ignores images not in the data directory. */
export async function deleteImage(url: string): Promise<void> {
  const dir = imagesDir();
  if (!dir || !url.startsWith("file://" + dir + "/")) return;
  await fs.unlink(fileUrlToPath(url)).catch(() => {});
}
