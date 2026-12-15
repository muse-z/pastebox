import { Clipboard, Storage, computed, signal } from "nsh";
import { deleteImage, deleteUnusedImages, hashBytes, imageDataUrl, isImageFile, saveImage, saveImageFile } from "./images";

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
  /** Where it stands in its collection (smaller first): the user orders a collection by hand. */
  order?: number;
  /** A name the user gave it, shown instead of the start of its text. */
  title?: string;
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
  /** How many times each shortcut of the hints was used: one used often enough is not hinted any more. */
  hintUses: Record<string, number>;
  /** Paste as plain text by default (⌥↩ does the other). */
  pastePlain: boolean;
  /** A clip chosen from the history becomes the first of 全部 again; off, it stays where it was copied. */
  moveUsedToTop: boolean;
  /** Apps whose copies are not recorded, added by the user. */
  ignoredApps: { id: string; name: string }[];
  /** Clips older than this many days (by last use) go away by themselves; 0 keeps them. Favorites and collections stay. */
  retentionDays: number;
  /** What the panel shows when it opens: as it was left, the top when something new was copied, or always the top. */
  openState: "keep" | "resetOnNew" | "reset";
  /** The AI tool that polishes (⌘R), by its id in ai.ts's PROVIDERS, or "custom". */
  aiProvider: string;
  /** The model chosen for each tool (none: the tool's own default, or the first of its list). */
  aiModels: Record<string, string>;
  /** Command lines the user changed, by tool; "custom" is the user's own. */
  aiCommands: Record<string, string>;
  /** Prompts the user changed, by style id. */
  aiPrompts: Record<string, string>;
  /** The polishing style used last, by its id in ai.ts's STYLES. */
  aiStyle: string;
}

export const history = signal<Clip[]>([]);
export const settings = signal<Settings>({
  paused: false,
  autoPaste: true,
  view: "compact",
  opacity: 1,
  showHints: true,
  hintUses: {},
  pastePlain: false,
  moveUsedToTop: true,
  ignoredApps: [],
  retentionDays: 0,
  openState: "resetOnNew",
  aiProvider: "claude",
  aiModels: {},
  aiCommands: {},
  aiPrompts: {},
  aiStyle: "polite",
});
/** The id of the favorites' tab among the tabs after 全部; it is not a collection, but is named and placed like one. */
export const FAVORITES = "pinned";
const FAVORITES_TAB: Folder = { id: FAVORITES, name: "收藏" };
/** The tabs after 全部, in the user's order: the favorites and the collections. */
export const tabList = signal<Folder[]>([FAVORITES_TAB]);
/** The collections, in tab order (without the favorites). */
export const folders = computed(() => tabList().filter((f) => f.id !== FAVORITES));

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
    if (f) {
      const list = JSON.parse(f) as Folder[];
      // Saved before the favorites' tab could be renamed and moved: it goes first, as it showed.
      tabList.set(list.some((x) => x.id === FAVORITES) ? list : [FAVORITES_TAB, ...list]);
    }
  } catch (e) {
    console.warn("PasteBox: could not load history", e);
  }
  prune();
  // Pictures of clips deleted in an earlier run (kept then for undo) are not needed any more.
  void deleteUnusedImages(new Set(history().filter((c) => c.kind === "image").map((c) => c.text))).catch(() => {});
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

/** Marks a clip as just used; it moves to the top as a new copy would, unless the user turned that off. */
function touch(id: string): void {
  const list = history();
  const clip = list.find((c) => c.id === id);
  if (!clip) return;
  const used = { ...clip, usedAt: Date.now() };
  history.set(settings().moveUsedToTop ? [used, ...list.filter((c) => c !== clip)] : list.map((c) => (c === clip ? used : c)));
  save();
}

/** Deletions that ⌘Z can take back, last first: the clips with where they stood. */
const undoStack: { clip: Clip; index: number }[][] = [];
const UNDO_DEPTH = 20;

/** Deletes clips; ⌘Z (`undoRemove`) puts them back. A picture's file goes when its deletion can no longer be undone. */
export function remove(ids: string | string[]): void {
  const gone = new Set(Array.isArray(ids) ? ids : [ids]);
  const list = history();
  const removed = list.flatMap((clip, index) => (gone.has(clip.id) ? [{ clip, index }] : []));
  if (removed.length === 0) return;
  undoStack.push(removed);
  while (undoStack.length > UNDO_DEPTH) undoStack.shift()!.forEach((r) => dropImage(r.clip));
  history.set(list.filter((c) => !gone.has(c.id)));
  save();
}

/** Puts back the clips of the last deletion where they were; how many came back. */
export function undoRemove(): number {
  const removed = undoStack.pop();
  if (!removed) return 0;
  const list = [...history()];
  for (const { clip, index } of removed) if (!list.some((c) => c.id === clip.id)) list.splice(Math.min(index, list.length), 0, clip);
  history.set(list);
  save();
  return removed.length;
}

/** Gives a clip a name (an empty one takes it away). */
export function setTitle(id: string, title: string): void {
  const t = title.trim().slice(0, 60);
  history.set(history().map((c) => (c.id === id ? { ...c, title: t || undefined } : c)));
  save();
}

/** Changes a clip's text (texts, links, code and colors only); its kind follows the new text. */
export function setText(id: string, text: string): void {
  if (!text.trim()) return;
  history.set(
    history().map((c) =>
      c.id === id && c.kind !== "image" && c.kind !== "file" ? { ...c, text: text.slice(0, MAX_TEXT), kind: classify(text) } : c,
    ),
  );
  save();
}

/** A text written in PasteBox itself (a template), at the top, in `folder` when given; its id. */
export function addSnippet(text: string, folder?: string): string | undefined {
  if (!text.trim()) return undefined;
  const now = Date.now();
  const clip: Clip = {
    id: newId(),
    kind: classify(text),
    text: text.slice(0, MAX_TEXT),
    createdAt: now,
    usedAt: now,
    pinned: false,
    folder,
    order: folder ? firstOrder(folder) : undefined,
  };
  history.set([clip, ...history()]);
  save();
  return clip.id;
}

/** Deletes the clips older than the chosen retention; favorites and collections stay. */
export function prune(): void {
  const days = settings().retentionDays;
  if (!days) return;
  const before = Date.now() - days * 86_400_000;
  const old = history().filter((c) => !kept(c) && c.usedAt < before);
  if (old.length === 0) return;
  old.forEach(dropImage);
  const gone = new Set(old.map((c) => c.id));
  history.set(history().filter((c) => !gone.has(c.id)));
  save();
}

/** Stops recording an app's copies. */
export function ignoreApp(app: { id: string; name: string }): void {
  if (settings().ignoredApps.some((a) => a.id === app.id)) return;
  saveSettings({ ignoredApps: [...settings().ignoredApps, app] });
}

/** Records an app's copies again. */
export function unignoreApp(id: string): void {
  saveSettings({ ignoredApps: settings().ignoredApps.filter((a) => a.id !== id) });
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
  Storage.setItem(FOLDERS_KEY, JSON.stringify(tabList())).catch(() => {});
}

/** Makes a collection and returns its id; an empty name makes none. */
export function addFolder(name: string): string | undefined {
  const n = name.trim().slice(0, 20);
  if (!n) return undefined;
  const same = folders().find((f) => f.name === n);
  if (same) return same.id;
  const id = newId();
  tabList.set([...tabList(), { id, name: n }]);
  saveFolders();
  return id;
}

/** Removes a collection; its clips stay in the history. */
export function removeFolder(id: string): void {
  if (id === FAVORITES) return;
  tabList.set(tabList().filter((f) => f.id !== id));
  saveFolders();
  history.set(history().map((c) => (c.folder === id ? { ...c, folder: undefined } : c)));
  save();
}

/** An order before every clip of the collection: a clip put in it goes to its top. */
function firstOrder(folder: string): number {
  const orders = history().filter((c) => c.folder === folder && c.order !== undefined).map((c) => c.order!);
  return orders.length ? Math.min(...orders) - 1 : 0;
}

/** Puts clips in a collection, or takes them out (`undefined`). */
export function setFolder(clipIds: string | string[], folder: string | undefined): void {
  const ids = new Set(Array.isArray(clipIds) ? clipIds : [clipIds]);
  let order = folder ? firstOrder(folder) : 0;
  history.set(
    history().map((c) => (ids.has(c.id) ? { ...c, folder, order: folder && c.folder !== folder ? order-- : c.order } : c)),
  );
  save();
}

/** Moves a clip one place up (-1) or down (1) in its collection, as the user orders it. */
export function moveInFolder(clipId: string, delta: number): void {
  const clip = history().find((c) => c.id === clipId);
  if (!clip?.folder) return;
  // Number the collection as it shows now, then swap the two places.
  const inFolder = folderOrder(history().filter((c) => c.folder === clip.folder));
  const i = inFolder.findIndex((c) => c.id === clipId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= inFolder.length) return;
  [inFolder[i], inFolder[j]] = [inFolder[j], inFolder[i]];
  const order = new Map(inFolder.map((c, n) => [c.id, n]));
  history.set(history().map((c) => (order.has(c.id) ? { ...c, order: order.get(c.id) } : c)));
  save();
}

/** A collection's clips as the user ordered them; those never moved keep their history order, after. */
function folderOrder(list: Clip[]): Clip[] {
  return list
    .map((c, i) => ({ c, key: c.order ?? Number.MAX_SAFE_INTEGER / 2 + i }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.c);
}

/** Renames a tab after 全部 (the favorites or a collection); an empty name, or one another tab has, changes nothing. */
export function renameFolder(id: string, name: string): boolean {
  const n = name.trim().slice(0, 20);
  if (!n || tabList().some((f) => f.id !== id && f.name === n)) return false;
  tabList.set(tabList().map((f) => (f.id === id ? { ...f, name: n } : f)));
  saveFolders();
  return true;
}

/** Moves a tab after 全部 (the favorites or a collection) one place left (-1) or right (1). */
export function moveFolder(id: string, delta: number): void {
  const list = [...tabList()];
  const i = list.findIndex((f) => f.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  tabList.set(list);
  saveFolders();
}

/** A text as plain text for pasting: trailing spaces cut from each line, blank lines around it dropped. */
export function plainText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/** Puts a clip back on the system clipboard; `plain` cleans a text first (`plainText`). */
export async function copyToClipboard(clip: Clip, plain = false): Promise<void> {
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
    lastSeen = plain ? plainText(clip.text) : clip.text;
    await Clipboard.writeText(lastSeen);
  }
  // A clip chosen from the history is the most recent one again: first in 全部 unless the user turned that off
  // (a collection keeps its own order).
  touch(clip.id);
}

/** Puts text on the clipboard that is not a clip of its own (several clips joined), without recording it. */
export async function copyText(text: string): Promise<void> {
  lastSeen = text;
  await Clipboard.writeText(text);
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

/** What a search looks in: the title, the text (a file's name rather than its URL) and the app it came from. */
function searchText(c: Clip): string {
  const body = c.kind === "image" ? "" : c.kind === "file" ? decodeURIComponent(c.text) : c.text;
  return `${c.title ?? ""}\n${body}\n${c.source?.name ?? ""}`.toLowerCase();
}

/** Whether a clip has every word of a search, in any order and with anything between them. */
export function matches(c: Clip, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const t = searchText(c);
  return words.every((w) => t.includes(w));
}

export const visible = computed(() => {
  const q = query().trim();
  const f = filter();
  let list = history();
  if (f === "pinned") list = list.filter((c) => c.pinned);
  else if (f !== "all") list = folderOrder(list.filter((c) => c.folder === f));
  // A collection keeps the user's order; elsewhere the most recent first. Favorites are not pinned to the top.
  return q ? list.filter((c) => matches(c, q)) : list;
});
