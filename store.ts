import { Clipboard, Storage, computed, signal } from "nsh";
import { deleteImage, hashBytes, imageDataUrl, isImageFile, saveImage, saveImageFile } from "./images";

export type ClipKind = "text" | "link" | "color" | "code" | "file" | "image";

export interface Clip {
  id: string;
  kind: ClipKind;
  /** Text content; for files, newline-joined file: URLs; for images, the `file:` URL of the app's copy. */
  text: string;
  /** Image size, for images only. */
  size?: { width: number; height: number };
  /** SHA-1 of an image's bytes, for images only: the same picture copied twice is one entry. */
  hash?: string;
  createdAt: number;
  /** Last time it was copied or pasted again. */
  usedAt: number;
  pinned: boolean;
  /** The app it was copied from (its bundle id and name), when known. */
  source?: { id: string; name: string };
  /** The collection the user put it in (a `Folder`'s id), if any. */
  folder?: string;
}

/** A collection the user made, shown as a tab beside 全部 and 收藏. */
export interface Folder {
  id: string;
  name: string;
}

const STORAGE_KEY = "pastebox.history.v1";
const SETTINGS_KEY = "pastebox.settings.v1";
const FOLDERS_KEY = "pastebox.folders.v1";
export const MAX_ITEMS = 300;
const MAX_TEXT = 100_000;

export interface Settings {
  paused: boolean;
  /** Paste into the front app after choosing (needs Accessibility permission). */
  autoPaste: boolean;
  /** How the panel shows the clips: one line each, two lines with the time, or a grid of tiles. */
  view: "compact" | "rich" | "grid";
  /** How opaque the panel is, from 0.3 to 1. */
  opacity: number;
  /** The row of key hints above the bottom bar (a guide for new users; it can be hidden). */
  showHints: boolean;
}

export const history = signal<Clip[]>([]);
export const settings = signal<Settings>({ paused: false, autoPaste: true, view: "compact", opacity: 1, showHints: true });
export const folders = signal<Folder[]>([]);

/** Whether a clip is kept when history is trimmed or cleared: a favorite, or one in a collection. */
function kept(c: Clip): boolean {
  return c.pinned || c.folder !== undefined;
}

/** What this app itself last wrote, so the monitor does not record it as new. */
let lastSeen = "";
/** `lastSeen` after this app put an image on the clipboard. */
const WROTE_IMAGE = "image:written";

export function classify(text: string): ClipKind {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return "link";
  if (/^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))$/i.test(t)) return "color";
  const lines = t.split("\n");
  const codeHints = /[{};]\s*$|^\s*(const|let|var|function|import|export|def|class|return|if|for|SELECT|func|fn|package)\b/m;
  if (lines.length > 1 && codeHints.test(t)) return "code";
  return "text";
}

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function load(): Promise<void> {
  try {
    const raw = await Storage.getItem(STORAGE_KEY);
    // Images from before they were saved to disk had urls that did not outlive the app.
    if (raw) history.set((JSON.parse(raw) as Clip[]).filter((c) => c.kind !== "image" || c.text.startsWith("file:")));
    const s = await Storage.getItem(SETTINGS_KEY);
    if (s) settings.set({ ...settings(), ...(JSON.parse(s) as Partial<Settings>) });
    const f = await Storage.getItem(FOLDERS_KEY);
    if (f) folders.set(JSON.parse(f) as Folder[]);
  } catch (e) {
    console.warn("PasteBox: could not load history", e);
  }
  const first = history().find((c) => c.kind !== "image");
  // Seed with the current clipboard so starting the app does not record it again.
  lastSeen = await Clipboard.readText().catch(() => first?.text ?? "");
}

let saveTimer: number | undefined;
function save(): void {
  if (saveTimer !== undefined) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = undefined;
    const keep = history().filter((c) => c.kind !== "image" || c.text.startsWith("file:"));
    let json = JSON.stringify(keep);
    // Stay under Storage's 5 MB: drop the oldest unpinned items until it fits.
    while (json.length > 4_500_000 && keep.length > 0) {
      const i = keep.map(kept).lastIndexOf(false);
      if (i < 0) break;
      keep.splice(i, 1);
      json = JSON.stringify(keep);
    }
    try {
      await Storage.setItem(STORAGE_KEY, json);
    } catch (e) {
      console.warn("PasteBox: could not save history", e);
    }
  }, 300) as unknown as number;
}

export function saveSettings(patch: Partial<Settings>): void {
  settings.set({ ...settings(), ...patch });
  Storage.setItem(SETTINGS_KEY, JSON.stringify(settings())).catch(() => {});
}

/** Adds a clip to the top, or moves an identical one there. */
export function add(kind: ClipKind, text: string, size?: Clip["size"], hash?: string, source?: Clip["source"]): void {
  if (!text || (kind !== "image" && !text.trim())) return;
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT);
  const now = Date.now();
  const list = history();
  const existing = list.find((c) => (hash ? c.hash === hash : c.text === text));
  let next: Clip[];
  if (existing) {
    next = [{ ...existing, usedAt: now, source: source ?? existing.source }, ...list.filter((c) => c !== existing)];
  } else {
    next = [{ id: newId(), kind, text, size, hash, source, createdAt: now, usedAt: now, pinned: false }, ...list];
  }
  // Trim the oldest unpinned items beyond the limit.
  while (next.length > MAX_ITEMS) {
    const i = next.map(kept).lastIndexOf(false);
    if (i < 0) break;
    dropImage(next.splice(i, 1)[0]);
  }
  history.set(next);
  save();
}

function dropImage(clip: Clip | undefined): void {
  if (clip?.kind === "image") deleteImage(clip.text).catch(() => {});
}

/** Marks a clip as just used without moving it. */
function touch(id: string): void {
  const now = Date.now();
  history.set(history().map((c) => (c.id === id ? { ...c, usedAt: now } : c)));
  save();
}

export function remove(id: string): void {
  dropImage(history().find((c) => c.id === id));
  history.set(history().filter((c) => c.id !== id));
  save();
}

export function togglePin(id: string): void {
  history.set(history().map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)));
  save();
}

export function clearUnpinned(): void {
  history().filter((c) => !kept(c)).forEach(dropImage);
  history.set(history().filter(kept));
  save();
}

function saveFolders(): void {
  Storage.setItem(FOLDERS_KEY, JSON.stringify(folders())).catch(() => {});
}

/** Makes a collection and returns its id; an empty name makes none. */
export function addFolder(name: string): string | undefined {
  const n = name.trim().slice(0, 20);
  if (!n) return undefined;
  const same = folders().find((f) => f.name === n);
  if (same) return same.id;
  const id = newId();
  folders.set([...folders(), { id, name: n }]);
  saveFolders();
  return id;
}

/** Removes a collection; its clips stay in the history. */
export function removeFolder(id: string): void {
  folders.set(folders().filter((f) => f.id !== id));
  saveFolders();
  history.set(history().map((c) => (c.folder === id ? { ...c, folder: undefined } : c)));
  save();
}

/** Puts a clip in a collection, or takes it out (`undefined`). */
export function setFolder(clipId: string, folder: string | undefined): void {
  history.set(history().map((c) => (c.id === clipId ? { ...c, folder } : c)));
  save();
}

/** Puts a clip back on the system clipboard. */
export async function copyToClipboard(clip: Clip): Promise<void> {
  if (clip.kind === "image") {
    // The system may hand the image back re-encoded (other bytes): the monitor skips its next image read.
    lastSeen = WROTE_IMAGE;
    await Clipboard.writeImage(await imageDataUrl(clip.text));
  } else if (clip.kind === "file") {
    // Files are written back as their paths (text).
    const paths = clip.text.split("\n").map((u) => decodeURIComponent(u.replace(/^file:\/\//, "")));
    lastSeen = paths.join("\n");
    await Clipboard.writeText(lastSeen);
  } else {
    lastSeen = clip.text;
    await Clipboard.writeText(clip.text);
  }
  // Choosing from the history keeps the clip where it is: only its last-used time changes.
  touch(clip.id);
}

/** Where a new clip came from, and whether it is private (a password manager's) and not to be kept. */
export interface Origin {
  source?: Clip["source"];
  private: boolean;
}

/**
 * Polls the system clipboard (it has no change event) and records new content.
 * `originOf` names the app a new clip came from (the one in front when it is seen); a private one is skipped.
 */
export function startMonitor(intervalMs = 500, originOf?: () => Promise<Origin>): () => void {
  const origin = async (): Promise<Origin> => (originOf ? originOf().catch(() => ({ private: false })) : { private: false });
  let busy = false;
  // Reading an image is costly: while one stays on the clipboard, look at it again only every few seconds.
  let imageCheckedAt = 0;
  const timer = setInterval(async () => {
    if (busy || settings().paused) return;
    busy = true;
    try {
      const files = await Clipboard.readFiles();
      if (files.length > 0) {
        const text = files.join("\n");
        if (text !== lastSeen) {
          lastSeen = text;
          // Copied pictures (WeChat, Finder, a browser's "copy image") come as image files: keep them as images.
          const o = await origin();
          if (o.private) return;
          const from = o.source;
          if (files.every(isImageFile)) {
            for (const f of files) {
              const img = await saveImageFile(f).catch((e) => {
                console.warn("PasteBox: could not read image file", f, e);
                return null;
              });
              if (img) add("image", img.url, img.size, img.hash, from);
              else add("file", f, undefined, undefined, from);
            }
          } else {
            add("file", text, undefined, undefined, from);
          }
        }
        return;
      }
      if (await Clipboard.hasText()) {
        const text = await Clipboard.readText();
        if (text && text !== lastSeen) {
          lastSeen = text;
          const o = await origin();
          if (!o.private) add(classify(text), text, undefined, undefined, o.source);
        }
        return;
      }
      if (await Clipboard.hasImage()) {
        const now = Date.now();
        if (lastSeen.startsWith("image:") && now - imageCheckedAt < 3000) return;
        imageCheckedAt = now;
        const img = await Clipboard.readImage();
        if (img) {
          // Each read gives a new url for the same image: compare by its bytes.
          const bytes = new Uint8Array(await (await fetch(img.url)).arrayBuffer());
          const hash = hashBytes(bytes);
          const key = "image:" + hash;
          if (lastSeen === WROTE_IMAGE) {
            lastSeen = key;
          } else if (key !== lastSeen) {
            lastSeen = key;
            const o = await origin();
            if (o.private) return;
            const from = o.source;
            const saved = await saveImage(bytes, "png", hash);
            if (saved) add("image", saved.url, img.size, hash, from);
            else console.warn("PasteBox: image not kept (no data directory or over 8 MB)");
          }
        }
      }
    } catch (e) {
      console.warn("PasteBox: clipboard read failed", e);
    } finally {
      busy = false;
    }
  }, intervalMs);
  return () => clearInterval(timer);
}

export const query = signal("");
/** The tab shown: everything, the favorites, or a collection's id. */
export const filter = signal<string>("all");

export const visible = computed(() => {
  const q = query().trim().toLowerCase();
  const f = filter();
  let list = history();
  if (f === "pinned") list = list.filter((c) => c.pinned);
  else if (f !== "all") list = list.filter((c) => c.folder === f);
  if (q) list = list.filter((c) => c.kind !== "image" && c.text.toLowerCase().includes(q));
  // Pinned first, then most recent.
  return [...list.filter((c) => c.pinned), ...list.filter((c) => !c.pinned)];
});
