import { Image, List, Scroll, Text, View, computed, effect, keymap, mount, signal, token, untracked } from "nsh";
import type { KeyBindingOptions, ListRef, Tokens } from "nsh";
import { Input } from "nsh/base";
import { Application, GlobalShortcut, Menu, Tray, Window, displays } from "nsh/desktop";
import type { WindowRef } from "nsh/desktop";
import process from "process";
import { pathOf, saveImageToDownloads, saveTextToDownloads } from "./images";
import {
  cursorAndFrontApp,
  frontSource,
  openAccessibilitySettings,
  pasteIntoFrontApp,
  returnToApp,
  revealInFinder,
  warmUp,
} from "./paste";
import {
  STYLES,
  allCommands,
  cachedPolish,
  chosenProvider,
  commandOf,
  findTools,
  loadPolishCache,
  modelOf,
  polishWithSettings,
  rememberPolish,
} from "./ai";
import { SettingsView, atLogin, openSettings, settingsOpen, toggleLaunchAtLogin } from "./Settings";
import { placeAtCursor } from "./place";
import { restartOnCrash, stopRestartOnCrash } from "./restart";
import { checkNow, pendingUpdate, restartToUpdate, startUpdateChecks } from "./updates";
import {
  type Clip,
  type Settings,
  add,
  addSnippet,
  clearUnpinned,
  copyText,
  copyToClipboard,
  addFolder,
  ignoreApp,
  moveFolder,
  renameFolder,
  FAVORITES,
  tabList,
  moveInFolder,
  prune,
  setText,
  setTitle,
  undoRemove,
  unignoreApp,
  filter,
  query,
  folders,
  removeFolder,
  setFolder,
  history,
  load,
  remove,
  saveSettings,
  settings,
  startMonitor,
  togglePin,
  visible,
} from "./store";

const HOTKEY = "mod+shift+v";
/** Global shortcuts that work without the panel: paste the newest clip as plain text, and pause or resume recording. */
const PASTE_LATEST_HOTKEY = "ctrl+alt+cmd+v";
const PAUSE_HOTKEY = "ctrl+alt+cmd+p";

const shown = signal(false);
const selected = signal(0);
const current = computed<Clip | undefined>(() => visible()[selected()]);
/** The selected clip's id: the selection follows the clip when the list changes around it. */
let selectedId: string | undefined;

/** Selects the clip at `index` of the visible list; `extend` (Shift) adds the clips from the last one to it. */
function select(index: number, extend = false): void {
  const list = visible();
  if (extend && list.length > 0) {
    const from = Math.max(0, list.findIndex((c) => c.id === selectedId));
    const [a, b] = from <= index ? [from, index] : [index, from];
    const ids = new Set(marked());
    if (ids.size === 0 && selectedId) ids.add(selectedId);
    for (let i = a; i <= b; i++) ids.add(list[i].id);
    marked.set([...ids]);
  } else {
    marked.set([]);
  }
  selected.set(index);
  selectedId = list[index]?.id;
}

/** The clips picked with Shift (two or more), in list order; empty when only one is selected. */
const marked = signal<string[]>([]);
/** The clips an action works on: the marked ones, else the selected one. */
function targets(): Clip[] {
  const ids = new Set(marked());
  if (ids.size > 1) return visible().filter((c) => ids.has(c.id));
  return current() ? [current()!] : [];
}
/** Whether the preview shows for every clip (Space), not only for the ones whose card cuts them short. */
const peek = signal(false);
/** What is being written in the panel instead of the list: a clip's text (⌘E), or a new text (⌘N, the + menu). */
const editing = signal<{ id?: string; folder?: string; text: string } | null>(null);
/** The clip whose title is being typed in the header (⌘T). */
const titling = signal<Clip | null>(null);
let draft = "";

/** Reopening the panel within this time goes back to the clip (and filter) selected when it closed. */
const RESTORE_SELECTION_MS = 60_000;
/** What was selected when the panel last closed. */
let lastClose: { at: number; id: string | undefined; filter: ReturnType<typeof filter>; newest: string | undefined } | null =
  null;

/** The tabs: everything, then the favorites and the user's collections in the order the user gave them. */
const tabs = computed(() => [{ key: "all", label: "全部" }, ...tabList().map((f) => ({ key: f.id, label: f.name }))]);
/** Whether a tab's name is being typed: a new collection's (the + button), or `renaming`'s new name. */
const naming = signal(false);
/** The tab being renamed while `naming`, or `undefined` for a new collection. */
let renaming: { id: string; name: string } | undefined;
/** Whether the search field shows (the F key); what it holds is `query`. */
const searching = signal(false);

/** Hides the search field and shows every clip again. */
function closeSearch(): void {
  searching.set(false);
  query.set("");
}
let newName = "";

/** The menu items that put a clip in a collection (or take it out), and one to make a new collection. */
function folderItems(clips: Clip[]) {
  const ids = clips.map((c) => c.id);
  return [
    ...folders().map((f) => {
      const all = clips.length > 0 && clips.every((c) => c.folder === f.id);
      return {
        label: `放入「${f.name}」`,
        checked: all,
        onSelect: () => setFolder(ids, all ? undefined : f.id),
      };
    }),
    {
      label: "新建收藏夹…",
      onSelect: () => startNaming(),
    },
  ];
}

/** Shows the name field: for a new collection, or with `tab` to rename that tab. */
function startNaming(tab?: { id: string; name: string }): void {
  renaming = tab;
  newName = tab?.name ?? "";
  searching.set(false);
  naming.set(true);
}

/** The right-click menu of a tab after 全部: rename it, move it, and for a collection, delete it. */
function tabMenu(t: { key: string; label: string }) {
  const at = tabList().findIndex((f) => f.id === t.key);
  return [
    { label: "重命名…", onSelect: () => startNaming({ id: t.key, name: t.label }) },
    { label: "左移", shortcut: "alt+left", disabled: at <= 0, onSelect: () => moveFolder(t.key, -1) },
    { label: "右移", shortcut: "alt+right", disabled: at >= tabList().length - 1, onSelect: () => moveFolder(t.key, 1) },
    ...(t.key === FAVORITES
      ? []
      : [
          { type: "separator" as const },
          {
            label: `删除收藏夹「${t.label}」`,
            onSelect: () => {
              if (filter() === t.key) showTab("all");
              removeFolder(t.key);
            },
          },
        ]),
  ];
}

/** Counts the tabs the user went to, so the list scrolls to the top each time. */
const tabShown = signal(0);

/** Goes to a tab as the user asks for it: its top, with its first clip selected. */
function showTab(key: string): void {
  if (key === filter()) return;
  filter.set(key);
  select(0);
  scrollY.set(0);
  tabShown.set(tabShown() + 1);
}

/** Shows the tab `delta` places from the current one (the left and right arrows). */
function moveTab(delta: number): void {
  const list = tabs();
  const i = Math.max(0, list.findIndex((t) => t.key === filter()));
  showTab(list[(i + delta + list.length) % list.length].key);
}

/** Makes the collection whose name was typed, and shows it. */
function commitFolder(): void {
  if (!naming()) return;
  naming.set(false);
  if (renaming) renameFolder(renaming.id, newName);
  else {
    const id = addFolder(newName);
    if (id) showTab(id);
  }
  renaming = undefined;
  newName = "";
  focusPanel();
}

const PANEL = { width: 320, height: 480 };
/** The title bar and the list's padding, in points: the bubble is placed by them. */
const HEADER_HEIGHT = 44;
const LIST_PAD = 4;
/** Where the panel's top left corner goes when it opens (screen points, top-left origin). */
const panelOrigin = signal<{ x: number; y: number } | null>(null);
let panelRef: WindowRef | undefined;
/** The app in front when the panel opened; it gets the focus back (and the paste) after a choice. */
let previousApp: number | null = null;
/** Whether this run already opened the Accessibility settings after a paste was refused. */
let askedForAccessibility = false;

async function togglePanel(): Promise<void> {
  if (shown()) {
    dismiss();
    return;
  }
  // What the panel opens on (设置 → 打开面板时): as it was left; the top when something was copied since
  // (else the last selection for a minute); or always the top.
  const policy = settings().openState;
  const nothingNew = history()[0]?.id === lastClose?.newest;
  const restore =
    lastClose && (policy === "keep" || (policy === "resetOnNew" && nothingNew && Date.now() - lastClose.at < RESTORE_SELECTION_MS))
      ? lastClose
      : null;
  naming.set(false);
  titling.set(null);
  editing.set(null);
  peek.set(false);
  if (policy !== "keep") closeSearch();
  filter.set(restore && tabs().some((t) => t.key === restore.filter) ? restore.filter : "all");
  const i = restore?.id ? visible().findIndex((c) => c.id === restore.id) : -1;
  select(Math.max(0, i));
  marked.set([]);
  // Shown from the top unless a selection is restored (the list may have scrolled down before).
  if (i <= 0) scrollY.set(0);
  console.info(`PasteBox: opening with ${visible().length} clips, newest ${history()[0]?.id ?? "none"}, selected ${Math.max(0, i)}`);
  const { cursor, frontApp } = await cursorAndFrontApp();
  previousApp = frontApp;
  panelOrigin.set(cursor ? placeAtCursor(cursor, PANEL, displays()) : null);
  shown.set(true);
  // The window may be reused rather than made anew: move it there too.
  const o = panelOrigin();
  if (o) panelRef?.setBounds({ origin: o, animated: false });
  panelAt.set(o);
  focusPanel();
  console.info(`PasteBox: cursor ${JSON.stringify(cursor)} → panel at ${JSON.stringify(o)}`);
  setTimeout(() => {
    const b = panelRef?.state()?.bounds;
    if (b) panelAt.set(b.origin);
    if (b) console.info(`PasteBox: panel shown at ${JSON.stringify(b.origin)}`);
  }, 500);
}

/** Closes the panel without choosing (Escape, the hotkey again) and gives the focus back to the previous app. */
function dismiss(): void {
  const app = previousApp;
  previousApp = null;
  shown.set(false);
  if (app) void returnToApp(app, false);
}

/** Brings the panel to the front with the keyboard focus, so arrows and Enter work at once. */
function focusPanel(): void {
  // Once now, and again after the window has shown: a window made anew is not there yet.
  const run = () => {
    panelRef?.focus();
  };
  run();
  setTimeout(run, 60);
}

/** How several clips are joined into one paste. */
type JoinStyle = "lines" | "dash" | "numbers";

/** Several clips' texts as one: a line each, a "- " list or a numbered list. */
function joinClips(clips: Clip[], style: JoinStyle): string {
  const texts = clips.filter((c) => c.kind !== "image").map((c) => (c.kind === "file" ? title(c) : c.text.trim()));
  if (style === "dash") return texts.map((t) => `- ${t}`).join("\n");
  if (style === "numbers") return texts.map((t, i) => `${i + 1}. ${t}`).join("\n");
  return texts.join("\n");
}

/**
 * Hides the panel, copies the clip and, when enabled, pastes it into the app that was in front.
 * `plain` pastes text as plain text (settings decide the default, ⌥↩ the other); several marked clips go as one text.
 */
async function choose(
  clip: Clip | undefined,
  paste = settings().autoPaste,
  plain = settings().pastePlain,
  join: JoinStyle = "lines",
): Promise<void> {
  const several = marked().length > 1 ? targets() : [];
  if (!clip && several.length === 0) return;
  const t0 = Date.now();
  const app = previousApp;
  previousApp = null;
  // Hide first, so the panel goes away at once while the copy and the switch back happen.
  shown.set(false);
  if (several.length > 0) await copyText(joinClips(several, join));
  else await copyToClipboard(clip!, plain);
  marked.set([]);
  // The panel took the focus: hand it back to the app the user was in, and paste there.
  const copied = Date.now();
  const result = await returnToApp(app, paste);
  console.info(`PasteBox: ${result} in ${Date.now() - t0} ms (copy ${copied - t0} ms)`);
  // Without Accessibility permission the clip is only copied: show where to grant it, once per run.
  if (result === "denied" && !askedForAccessibility) {
    askedForAccessibility = true;
    void openAccessibilitySettings();
  }
}

function relTime(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "刚刚";
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

function title(clip: Clip): string {
  if (clip.kind === "image") return `图片 ${clip.size?.width ?? "?"}×${clip.size?.height ?? "?"}`;
  if (clip.kind === "file") {
    const files = clip.text.split("\n");
    const name = decodeURIComponent(files[0].split("/").pop() ?? files[0]);
    return files.length > 1 ? `${name} 等 ${files.length} 个文件` : name;
  }
  return clip.text.trim().replace(/\s+/g, " ").slice(0, 200);
}

/** Lucide icons (the design system's only icon family), drawn as template images tinted with a token. */
const ICONS = {
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  list: '<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
} as const;


function Icon(props: { name: keyof typeof ICONS; size: number; color: keyof Tokens }) {
  const src = () =>
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[props.name]}</svg>`,
    );
  return <Image src={src()} style={{ width: props.size, height: props.size, tintColor: token(props.color) as string }} />;
}

/** How wide a clip's text is, in Chinese characters (Latin letters count about half). */
function textWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 0x2e7f ? 1 : 0.55;
  return w;
}

const view = () => settings().view;
/** A grid tile's height with the gap under it, and how many tiles a row has. */
const TILE_HEIGHT = 124;
const GRID_COLUMNS = 2;

/** Whether a clip's text does not fit its card in the current view (the bubble shows it then). */
function overflows(clip: Clip): boolean {
  const t = clip.text.trim();
  const lines = t.split("\n").length;
  if (view() === "compact") return lines > 1 || textWidth(t) > 18;
  if (view() === "rich") return lines > 1 || textWidth(t) > 11;
  return lines > 4 || textWidth(t) > 30;
}

/** A card's height with the gap under it: the bubble is placed by the cards above the selected one. */
function rowHeight(_clip: Clip): number {
  // Every card of a view is as tall as the others, a picture's too.
  return view() === "rich" ? 8 + 56 : 8 + 4 + 24 + 22 + 6 + 18;
}

/** How far down the list the selected clip's card starts. */
function selectedTop(): number {
  if (view() === "grid") return Math.floor(selected() / GRID_COLUMNS) * TILE_HEIGHT;
  return visible().slice(0, selected()).reduce((sum, c) => sum + rowHeight(c), 0);
}

/** The clock time of today's clips, the date of older ones. */
function clockTime(ts: number): string {
  const d = new Date(ts);
  const two = (n: number) => String(n).padStart(2, "0");
  return new Date().toDateString() === d.toDateString()
    ? `${two(d.getHours())}:${two(d.getMinutes())}`
    : `${d.getMonth() + 1}月${d.getDate()}日`;
}


/** Where the icons of the apps clips came from are kept (written by the helper). */
const ICONS_DIR = process.dataDir ? `${process.dataDir}/icons` : null;

/** The icon of the app a clip was copied from; an empty space of its size when the app is not known. */
function SourceIcon(props: { clip: () => Clip; size: number }) {
  return props.clip().source && ICONS_DIR ? (
    <Image
      src={`file://${ICONS_DIR}/${props.clip().source!.id}.png`}
      tooltip={props.clip().source!.name}
      style={{ width: props.size, height: props.size }}
    />
  ) : (
    <View style={{ width: props.size, height: props.size }} />
  );
}

/** What a card says under its content. */
function footnote(clip: Clip): string {
  if (clip.kind === "image") return `${clip.size?.width ?? "?"} × ${clip.size?.height ?? "?"}`;
  if (clip.kind === "file") return `${clip.text.split("\n").length} 个文件`;
  return `${clip.text.length} 个字符`;
}

const CARD = "flex-1 rounded-2xl border-2 px-4 py-3 gap-1.5";
const CARD_RICH = "flex-1 flex-row items-center gap-3 rounded-2xl border-2 px-4";
const CARD_TILE = "flex-1 rounded-2xl border-2 p-2.5 gap-1.5";
/** A card over the frosted panel: see-through until it is selected (or hovered), then solid with a blue outline. */
const CARD_ON = "border-primary bg-card shadow-sm";
const CARD_OFF = "border-transparent bg-card/55 hover:bg-card/80";

function Row(props: { item: () => Clip; index: () => number; list: () => ListRef | undefined }) {
  const active = () => props.index() === selected() || marked().includes(props.item().id);
  const clip = () => props.item();
  return (
    <View
      onPress={(e) => {
        if (e.modifiers.shift) select(props.index(), true);
        else if (props.index() === selected() && marked().length < 2) void choose(clip());
        else select(props.index());
      }}
      onContextMenu={(e) => {
        // A right click inside the marked clips acts on all of them.
        if (!marked().includes(clip().id)) select(props.index());
        void Menu.popup(clipMenu(), e.pagePosition);
      }}
      class={view() === "grid" ? "flex-1 px-1 pb-2" : "px-3 pb-2"}
      style={{ height: view() === "grid" ? TILE_HEIGHT : rowHeight(clip()) }}
    >
      {clip().kind === "image" && view() !== "rich" ? (
        <View
          class={
            active()
              ? `flex-1 rounded-2xl border-2 overflow-hidden ${CARD_ON}`
              : `flex-1 rounded-2xl border-2 overflow-hidden ${CARD_OFF}`
          }
        >
          {/* At its own size, not scaled: the card shows the part of the picture that fits, from its top left. */}
          <Image src={clip().text} class="flex-1" style={{ objectFit: "none", objectPosition: "left top" }} />
        </View>
      ) : view() === "rich" ? (
        // One row on one center line: where it came from, what it is, when.
        <View class={active() ? `${CARD_RICH} ${CARD_ON}` : `${CARD_RICH} ${CARD_OFF}`}>
          <SourceIcon clip={clip} size={24} />
          {clip().kind === "image" ? (
            <View class="flex-1 flex-row items-center gap-2.5">
              <View class="w-16 h-9 rounded-md overflow-hidden border border-border bg-background">
                <Image src={clip().text} class="flex-1" style={{ objectFit: "cover", objectPosition: "top" }} />
              </View>
              <Text
                class={
                  clip().title
                    ? "flex-1 line-clamp-1 text-xs leading-4 font-semibold text-primary"
                    : "flex-1 line-clamp-1 text-xs leading-4 text-muted-foreground"
                }
              >
                {clip().title ?? footnote(clip())}
              </Text>
            </View>
          ) : clip().title ? (
            // A titled clip: its title, small, over what it pastes.
            <View class="flex-1 gap-0.5">
              <Text class="line-clamp-1 text-[11px] leading-[14px] font-semibold text-primary">{clip().title}</Text>
              <Text
                class={
                  clip().kind === "code"
                    ? "line-clamp-1 text-[13px] leading-5 font-mono text-foreground"
                    : "line-clamp-1 text-sm leading-5 text-foreground"
                }
              >
                {title(clip())}
              </Text>
            </View>
          ) : (
            <Text
              class={
                clip().kind === "code"
                  ? "flex-1 line-clamp-1 text-[13px] leading-[22px] font-mono text-foreground"
                  : "flex-1 line-clamp-1 text-[15px] leading-[22px] text-foreground"
              }
            >
              {title(clip())}
            </Text>
          )}
          <View class="flex-row items-center gap-1">
            {clip().pinned ? <Icon name="star" size={11} color="warning" /> : null}
            <Text class="text-xs leading-4 text-muted-foreground">{clockTime(clip().usedAt)}</Text>
          </View>
        </View>
      ) : view() === "grid" ? (
        <View class={active() ? `${CARD_TILE} ${CARD_ON}` : `${CARD_TILE} ${CARD_OFF}`}>
          {clip().kind === "color" ? (
            <View class="flex-1 rounded-lg border border-border" style={{ backgroundColor: clip().text.trim() }} />
          ) : (
            <View class="flex-1 gap-0.5">
              {clip().title ? (
                <Text class="line-clamp-1 text-[11px] leading-[14px] font-semibold text-primary">{clip().title}</Text>
              ) : null}
              <Text class="flex-1 text-[13px] leading-5 text-foreground" style={{ numberOfLines: clip().title ? 3 : 4 }}>
                {clip().kind === "file" ? title(clip()) : clip().text.trim().slice(0, 300)}
              </Text>
            </View>
          )}
          <View class="h-4 flex-row items-center gap-1">
            {clip().source ? <SourceIcon clip={clip} size={15} /> : null}
            <Text class="text-[11px] leading-4 text-tertiary">{clockTime(clip().usedAt)}</Text>
            {clip().pinned ? <Icon name="star" size={11} color="warning" /> : null}
          </View>
        </View>
      ) : (
      <View class={active() ? `${CARD} ${CARD_ON}` : `${CARD} ${CARD_OFF}`}>
        {clip().kind === "color" ? (
          <View class="h-[22px] flex-row items-center gap-2">
            <View class="w-4 h-4 rounded-full border border-border" style={{ backgroundColor: clip().text.trim() }} />
            <Text class="text-sm leading-[22px] font-mono text-foreground">{clip().text.trim()}</Text>
          </View>
        ) : (
          <Text class="h-[22px] line-clamp-1 text-sm leading-[22px] text-foreground">{title(clip())}</Text>
        )}
        {/* The footnote; a titled clip shows its title here, small, above the length and age. */}
        <View class="h-[18px] flex-row items-center gap-1.5">
          {clip().title ? (
            <Text class="shrink line-clamp-1 text-xs leading-[18px] font-semibold text-primary">{clip().title}</Text>
          ) : null}
          <Text class="shrink-0 text-xs leading-[18px] text-muted-foreground">
            {clip().title ? relTime(clip().usedAt) : `${footnote(clip())} · ${relTime(clip().usedAt)}`}
          </Text>
          {clip().pinned ? <Icon name="star" size={12} color="warning" /> : null}
          <View class="flex-1" />
          {props.index() < 9 ? (
            <Text class="text-xs leading-[18px] text-tertiary">{`⌘${props.index() + 1}`}</Text>
          ) : null}
        </View>
      </View>
      )}
    </View>
  );
}

/** The menu of the selected clip, or of the marked clips when there are several (a right click). */
function clipMenu() {
  const clips = targets();
  if (clips.length > 1) {
    return [
      {
        label: `合并粘贴 ${clips.length} 项`,
        submenu: [
          { label: "每项一行", onSelect: () => void choose(undefined, true, true, "lines") },
          { label: "短横线列表（- ）", onSelect: () => void choose(undefined, true, true, "dash") },
          { label: "编号列表（1. ）", onSelect: () => void choose(undefined, true, true, "numbers") },
        ],
      },
      { label: "合并复制（每项一行）", onSelect: () => void choose(undefined, false, true, "lines") },
      { type: "separator" as const },
      { label: "放入收藏夹", submenu: folderItems(clips) },
      { type: "separator" as const },
      { label: `删除 ${clips.length} 项`, onSelect: () => deleteTargets() },
    ];
  }
  const clip = clips[0];
  if (!clip) return [];
  const files = clip.kind === "file" ? clip.text.split("\n").map(pathOf) : [];
  return [
    { label: "粘贴", onSelect: () => void choose(clip, true) },
    { label: settings().pastePlain ? "粘贴原文" : "以纯文本粘贴", onSelect: () => void choose(clip, true, !settings().pastePlain) },
    { label: "仅复制", onSelect: () => void choose(clip, false) },
    { type: "separator" as const },
    { label: clip.pinned ? "取消收藏" : "收藏", onSelect: () => togglePin(clip.id) },
    { label: "放入收藏夹", submenu: folderItems([clip]) },
    { label: clip.title ? "修改标题…" : "添加标题…", shortcut: "mod+t", onSelect: () => startTitle(clip) },
    clip.kind !== "image" && clip.kind !== "file" && { label: "编辑文本…", shortcut: "mod+e", onSelect: () => startEdit(clip) },
    canPolish(clip) && { label: "AI 润色", shortcut: "mod+r", onSelect: () => startPolish(clip) },
    { type: "separator" as const },
    files.length > 0 && { label: "在访达中显示", onSelect: () => void revealInFinder(files) },
    files.length > 0 && { label: "复制完整路径", onSelect: () => void copyText(files.join("\n")) },
    clip.kind === "image" && { label: "在访达中显示", onSelect: () => void revealInFinder([pathOf(clip.text)]) },
    clip.kind !== "file" && { label: "保存到「下载」", shortcut: "mod+shift+s", onSelect: () => void saveToDisk(clip) },
    { type: "separator" as const },
    clip.source && {
      label: `不再记录来自「${clip.source.name}」的内容`,
      onSelect: () => ignoreApp(clip.source!),
    },
    { label: "删除", shortcut: "mod+backspace", onSelect: () => deleteTargets() },
  ];
}

/** Deletes the marked clips, or the selected one; ⌘Z brings them back. */
function deleteTargets(): void {
  const ids = targets().map((c) => c.id);
  if (ids.length === 0) return;
  remove(ids);
  marked.set([]);
}

/** Saves a text or picture clip as a file in Downloads and shows it in Finder. */
async function saveToDisk(clip: Clip): Promise<void> {
  try {
    const path = clip.kind === "image" ? await saveImageToDownloads(clip.text) : await saveTextToDownloads(clip.text);
    if (path) await revealInFinder([path]);
  } catch (e) {
    console.warn("PasteBox: could not save", e);
  }
}

/** Starts typing a title for a clip in the header (⌘T). */
function startTitle(clip: Clip): void {
  naming.set(false);
  searching.set(false);
  draft = clip.title ?? "";
  titling.set(clip);
}

function commitTitle(): void {
  const clip = titling();
  if (!clip) return;
  setTitle(clip.id, draft);
  titling.set(null);
  focusPanel();
}

/** Opens the editor on a clip's text (⌘E). */
function startEdit(clip: Clip): void {
  if (clip.kind === "image" || clip.kind === "file") return;
  draft = clip.text;
  editing.set({ id: clip.id, text: clip.text });
}

/** Opens the editor on a new text, kept in the collection shown (if one is). */
function startSnippet(): void {
  draft = "";
  const f = filter();
  editing.set({ folder: f !== "all" && f !== "pinned" ? f : undefined, text: "" });
}

/** Saves what the editor holds (⌘↩). */
function commitEdit(): void {
  const e = editing();
  if (!e) return;
  if (e.id) setText(e.id, draft);
  else {
    const id = addSnippet(draft, e.folder);
    if (id) {
      if (!e.folder && filter() === "pinned") togglePin(id);
      select(Math.max(0, visible().findIndex((c) => c.id === id)));
    }
  }
  editing.set(null);
  focusPanel();
}

/** The editor that takes the list's place while a text is written. */
function Editor() {
  return (
    <View class="flex-1 px-3 pb-2 gap-2">
      <View class="flex-1 rounded-(--radius) border-2 border-primary bg-card p-3">
        <Input
          autoFocus
          multiline
          testID="editor"
          placeholder={editing()?.id ? "" : "写一段常用的文字，比如回复模板"}
          defaultValue={untracked(editing)?.text ?? ""}
          onChange={(e) => (draft = e.value)}
          class="flex-1 text-sm leading-[22px] text-foreground placeholder:text-muted-foreground"
        />
      </View>
      <View class="flex-row items-center gap-2">
        <Text class="flex-1 text-xs leading-[18px] text-muted-foreground" style={{ numberOfLines: 1 }}>
          {editing()?.id ? "编辑文本" : "新建文本片段"}
        </Text>
        <View
          role="button"
          testID="editor-cancel"
          onPress={() => {
            editing.set(null);
            focusPanel();
          }}
          class="h-7 justify-center rounded-full px-3 hover:bg-accent"
        >
          <Text class="text-[13px] leading-[18px] text-muted-foreground">取消</Text>
        </View>
        <View role="button" testID="editor-save" onPress={commitEdit} class="h-7 justify-center rounded-full px-3 bg-primary">
          <Text class="text-[13px] leading-[18px] text-primary-foreground">保存</Text>
        </View>
      </View>
    </View>
  );
}

/** AI polishing (⌘R): a clip's text rewritten by an AI tool in one of the styles, shown in the list's place. */
const polishing = signal<{
  clip: Clip;
  style: number;
  text: string;
  state: "running" | "done" | "error";
  error?: string;
  /** When it started, and how long it took once it ended. */
  startedAt: number;
  ms?: number;
  /** It came from the cache (a rewrite done in the last day), not from the tool just now. */
  cached?: boolean;
} | null>(null);
let stopPolish: (() => void) | undefined;

function canPolish(clip: Clip | undefined): boolean {
  return !!clip && clip.kind !== "image" && clip.kind !== "file" && clip.kind !== "color" && !!clip.text.trim();
}

/**
 * Starts (or restarts, in another style) the rewrite of a clip. A rewrite done in the last day with the same
 * settings shows again at once, unless `fresh` asks the tool again (⌘R).
 */
function startPolish(
  clip: Clip,
  style = Math.max(0, STYLES.findIndex((s) => s.id === settings().aiStyle)),
  fresh = false,
): void {
  if (!canPolish(clip)) return;
  stopPolish?.();
  naming.set(false);
  titling.set(null);
  peek.set(false);
  if (settings().aiStyle !== STYLES[style].id) saveSettings({ aiStyle: STYLES[style].id });
  const hit = fresh ? undefined : cachedPolish(clip.text, style);
  if (hit) {
    stopPolish = undefined;
    polishing.set({ clip, style, text: hit.text, state: "done", startedAt: hit.at, ms: hit.ms, cached: true });
    return;
  }
  polishing.set({ clip, style, text: "", state: "running", startedAt: Date.now() });
  const mine = () => polishing()?.clip === clip && polishing()?.style === style;
stopPolish = polishWithSettings(clip.text, style, {
    text: (t) => mine() && polishing.set({ ...polishing()!, text: polishing()!.text + t }),
    done: () => {
      if (!mine()) return;
      const p = polishing()!;
      const ms = Date.now() - p.startedAt;
      polishing.set({
        ...p,
        text: p.text.trim(),
        state: p.text.trim() ? "done" : "error",
        error: "没有得到结果，再试一次",
        ms,
      });
      if (p.text.trim()) rememberPolish(clip.text, style, p.text.trim(), ms);
    },
    error: (message) =>
      mine() && polishing.set({ ...polishing()!, state: "error", error: message, ms: Date.now() - polishing()!.startedAt }),
  });
}

function closePolish(): void {
  stopPolish?.();
  stopPolish = undefined;
  polishing.set(null);
}

/** Moves to the next or previous style and rewrites in it (from the cache when it can). */
function cycleStyle(delta: number): void {
  const p = polishing();
  if (p) startPolish(p.clip, (p.style + delta + STYLES.length) % STYLES.length);
}

/** Asks the tool again for the style shown, past the cache (⌘R). */
function polishAgain(): void {
  const p = polishing();
  if (p) startPolish(p.clip, p.style, true);
}

/** Keeps the rewrite as a clip of its own (the original stays as it was), then pastes or copies it. */
function usePolish(paste: boolean): void {
  const p = polishing();
  if (!p || p.state !== "done") return;
  closePolish();
  marked.set([]);
  add(p.clip.kind === "code" ? "code" : "text", p.text, undefined, undefined, p.clip.source);
  const clip = history().find((c) => c.text === p.text);
  if (clip) void choose(clip, paste);
}

/** The styles, in the title bar while a rewrite shows (in the tabs' place). */
function StyleChips() {
  return (
    <View class="flex-1 flex-row items-center gap-1">
      {STYLES.map((s, i) => (
        <Chip
          label={s.label}
          testID={`style-${s.id}`}
          on={() => polishing()?.style === i}
          onPress={() => polishing() && startPolish(polishing()!.clip, i)}
        />
      ))}
    </View>
  );
}

/** Seconds as the footer shows them: 3.1 秒, 12 秒. */
function seconds(ms: number): string {
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.round(ms / 1000)} 秒`;
}

/** Ticks while a rewrite runs (the Polish view drives it), so its time counts up. */
const clock = signal(Date.now());

/** Which tool and model the rewrite used, and how long it took (counting while it runs). */
function polishInfo(): string {
  const p = polishing();
  if (!p) return "";
  const tool = chosenProvider();
  const command = (commandOf(tool).trim().split(/\s+/)[0] ?? "").split("/").pop() || tool.name;
  const model = modelOf(tool);
  const time = seconds(p.ms ?? Math.max(0, clock() - p.startedAt));
  return [command, model, time, p.cached ? "缓存" : ""].filter(Boolean).join(" · ");
}

function Chip(props: { label: string; on: () => boolean; onPress: () => void; testID?: string }) {
  return (
    <View
      role="button"
      testID={props.testID}
      onPress={props.onPress}
      class={props.on() ? "h-7 justify-center rounded-full px-2 bg-primary" : "h-7 justify-center rounded-full px-2 hover:bg-accent"}
    >
      <Text class={props.on() ? "text-[13px] leading-[18px] text-primary-foreground" : "text-[13px] leading-[18px] text-muted-foreground"}>
        {props.label}
      </Text>
    </View>
  );
}

/** The rewrite, beside the original: the styles on top, the result as it arrives, and what the keys do. */
function Polish() {
  const p = () => polishing();
  effect(() => {
    if (polishing()?.state !== "running") return;
    const timer = setInterval(() => clock.set(Date.now()), 100);
    return () => clearInterval(timer);
  });
  return (
    <View class="flex-1 px-3 pb-2 gap-2">
      <View class="rounded-(--radius) bg-card/55 px-3 py-2">
        <Text class="text-xs leading-[18px] text-muted-foreground" style={{ numberOfLines: 3 }}>
          {p()?.clip.text.trim() ?? ""}
        </Text>
      </View>
      <View class="flex-1 rounded-(--radius) border-2 border-primary bg-card px-3 py-2.5">
        <Scroll class="flex-1">
          {p()?.state === "error" ? (
            <Text testID="polish-error" class="text-sm leading-[22px] text-destructive">
              {p()!.error ?? "出错了"}
            </Text>
          ) : p()?.text ? (
            <Text testID="polish-result" class="text-sm leading-[22px] text-foreground">
              {p()!.text}
            </Text>
          ) : (
            <Text class="text-sm leading-[22px] text-muted-foreground">正在用 {chosenProvider().name} 润色…</Text>
          )}
        </Scroll>
      </View>
      <View class="flex-row items-center gap-2">
        <Text testID="polish-info" class="flex-1 text-xs leading-[18px] text-muted-foreground" style={{ numberOfLines: 1 }}>
          {polishInfo()}
        </Text>
        <View
          role="button"
          testID="polish-copy"
          disabled={p()?.state !== "done"}
          onPress={() => usePolish(false)}
          class="h-7 justify-center rounded-full px-3 hover:bg-accent disabled:opacity-40"
        >
          <Text class="text-[13px] leading-[18px] text-muted-foreground">复制 ⌘C</Text>
        </View>
        <View
          role="button"
          testID="polish-paste"
          disabled={p()?.state !== "done"}
          onPress={() => usePolish(true)}
          class="h-7 justify-center rounded-full px-3 bg-primary disabled:opacity-40"
        >
          <Text class="text-[13px] leading-[18px] text-primary-foreground">粘贴 ↩</Text>
        </View>
      </View>
    </View>
  );
}

/** The preview bubble beside the panel: the selected clip in full, when its row cannot show it (a picture, long text). */
const BUBBLE_WIDTH = 360;
/** Where the list is scrolled to, to put the bubble at the selected row. */
const scrollY = signal(0);
/** Where the panel is on the screen (kept as it opens; `null` until then). */
const panelAt = signal<{ x: number; y: number } | null>(null);
let bubbleRef: WindowRef | undefined;

/** Whether a clip's row leaves something out that the bubble shows. */
function needsBubble(clip: Clip | undefined): boolean {
  if (!clip) return false;
  if (clip.kind === "image") return true;
  if (clip.kind === "color") return false;
  if (clip.kind === "file") return clip.text.includes("\n");
  return overflows(clip);
}

const bubbleOpen = computed(
  () => shown() && panelAt() !== null && editing() === null && polishing() === null && current() !== undefined && (peek() || needsBubble(current())),
);

/** The bubble's top left corner: left of the panel (right when the display ends there), level with the selected row. */
const bubbleOrigin = computed(() => {
  const p = panelAt() ?? { x: 0, y: 0 };
  const rowTop = HEADER_HEIGHT + LIST_PAD + selectedTop() - scrollY();
  const y = p.y + Math.max(HEADER_HEIGHT, Math.min(PANEL.height - 80, rowTop));
  const d = displays().find(
    (d) => p.x >= d.bounds.origin.x && p.x < d.bounds.origin.x + d.bounds.size.width,
  );
  const left = d ? d.visibleBounds.origin.x : -Infinity;
  const x = p.x - 8 - BUBBLE_WIDTH >= left ? p.x - 8 - BUBBLE_WIDTH : p.x + PANEL.width + 8;
  return { x, y };
});

function Bubble() {
  const clip = () => current();
  const imageHeight = () => {
    const size = clip()?.size;
    const w = BUBBLE_WIDTH - 24;
    if (!size?.width || !size.height) return 200;
    return Math.round(Math.max(60, Math.min(320, (w * size.height) / size.width)));
  };
  return (
    <View class="w-[360px] rounded-2xl border border-border bg-card p-3 gap-2 shadow-md" style={{ opacity: settings().opacity }}>
      {clip()?.kind === "image" ? (
        <Image src={clip()!.text} class="rounded-(--radius)" style={{ height: imageHeight(), objectFit: "contain" }} />
      ) : (
        <Text
          class={
            clip()?.kind === "code"
              ? "text-xs leading-[18px] font-mono text-foreground"
              : "text-sm leading-[22px] text-foreground"
          }
          style={{ numberOfLines: peek() ? 30 : 14 }}
        >
          {clip()?.kind === "file"
            ? clip()!.text.split("\n").map((u) => decodeURIComponent(u.replace(/^file:\/\//, ""))).join("\n")
            : (clip()?.text.trim().slice(0, 3000) ?? "")}
        </Text>
      )}
      {clip()?.title ? <Text class="text-xs leading-[18px] font-semibold text-muted-foreground">{clip()!.title}</Text> : null}
      {/* The app it came from (when known), when it was used, and its size */}
      <View class="flex-row items-center gap-1.5">
        {clip()?.source ? <SourceIcon clip={() => clip()!} size={16} /> : null}
        <Text class="text-xs leading-[18px] text-muted-foreground">{clip() ? relTime(clip()!.usedAt) : ""}</Text>
        <View class="flex-1" />
        <Text class="text-xs leading-[18px] text-muted-foreground">{clip() ? footnote(clip()!) : ""}</Text>
      </View>
    </View>
  );
}

function Panel() {
  let list: ListRef | undefined;
  const move = (delta: number) => {
    const n = visible().length;
    if (n === 0) return;
    const next = Math.max(0, Math.min(n - 1, selected() + delta));
    select(next);
    list?.scrollToIndex({ index: next, animated: false, viewPosition: 0.5 });
  };

  // Keep the selected clip selected as the list changes (a new clip, a filter); if it is gone, stay near its place.
  effect(() => {
    const list = visible();
    untracked(() => {
      const i = selectedId ? list.findIndex((c) => c.id === selectedId) : -1;
      if (i >= 0) {
        if (i !== selected()) selected.set(i);
      } else {
        select(Math.max(0, Math.min(selected(), list.length - 1)));
      }
    });
  });

  // A tab the user goes to shows from its top.
  effect(() => {
    if (tabShown() === 0) return;
    setTimeout(() => list?.scrollToIndex({ index: 0, animated: false, viewPosition: 0 }), 0);
  });

  // Each time the panel opens, bring the selected clip into view.
  effect(() => {
    if (!shown()) return;
    const i = untracked(selected);
    setTimeout(() => list?.scrollToIndex({ index: i, animated: false, viewPosition: 0.5 }), 0);
  });

  /** Whether something is being typed that the list keys must leave alone (a name, a title, the editor). */
  const typing = () => naming() || titling() !== null || editing() !== null || polishing() !== null;

  // A closed panel stops a rewrite that is still running.
  effect(() => {
    if (!shown()) untracked(closePolish);
  });
  // While a rewrite shows: Tab changes the style, ⌘C copies, ⌘R runs it again.
  effect(() => {
    if (!shown() || !polishing() || editing()) return;
    return bindKeys(
      {
        tab: () => cycleStyle(1),
        "shift+tab": () => cycleStyle(-1),
        "mod+c": () => usePolish(false),
        "mod+r": polishAgain,
      },
      { when: "always" },
    );
  });
  const jump = (index: number) => {
    const n = visible().length;
    if (n === 0) return;
    select(Math.max(0, Math.min(n - 1, index)));
    list?.scrollToIndex({ index: selected(), animated: false, viewPosition: 0.5 });
  };
  const extend = (delta: number) => {
    const n = visible().length;
    if (n === 0) return;
    const next = Math.max(0, Math.min(n - 1, selected() + delta));
    select(next, true);
    list?.scrollToIndex({ index: next, animated: false, viewPosition: 0.5 });
  };
  const reorder = (delta: number) => {
    const f = filter();
    if (f === "all" || f === "pinned" || !current()) return;
    const id = current()!.id;
    moveInFolder(id, delta);
    jump(visible().findIndex((c) => c.id === id));
  };
  const moveTabPlace = (delta: number) => {
    const f = filter();
    if (f !== "all") moveFolder(f, delta);
  };

  // The arrows repeat while held. While a name, a title or a text is typed, these keys belong to the input:
  // they are bound only while nothing is (the search field keeps them, so the list moves as one searches).
  effect(() => {
    if (!shown() || typing()) return;
    return bindKeys(
    {
      up: () => !typing() && move(-1),
      down: () => !typing() && move(1),
      "shift+up": () => !typing() && extend(-1),
      "shift+down": () => !typing() && extend(1),
      "alt+up": () => !typing() && reorder(-1),
      "alt+down": () => !typing() && reorder(1),
    },
    { when: "always", repeat: true },
    );
  });
  // Key bindings are the app's, not one window's: the panel's hold only while it shows, so they leave
  // the settings window's fields alone.
  effect(() => {
    if (!shown()) return;
    const offs = [
  // Left and right move the caret while a field is typed in, and change tab otherwise. F opens the search, Space the preview.
  bindKeys({
    left: () => (polishing() ? cycleStyle(-1) : moveTab(-1)),
    right: () => (polishing() ? cycleStyle(1) : moveTab(1)),
  }, { repeat: true }),
  bindKeys({
    f: () => {
      naming.set(false);
      searching.set(true);
    },
    space: () => peek.set(!peek()),
    "mod+up": () => jump(0),
    "mod+down": () => jump(visible().length - 1),
    "mod+left": () => showTab(tabs()[0].key),
    "mod+right": () => showTab(tabs()[tabs().length - 1].key),
    "alt+left": () => moveTabPlace(-1),
    "alt+right": () => moveTabPlace(1),
    "mod+z": () => {
      const n = undoRemove();
      if (n > 0) marked.set([]);
    },
    "mod+t": () => current() && startTitle(current()!),
    "mod+e": () => !polishing() && current() && startEdit(current()!),
    "mod+r": () => !typing() && current() && startPolish(current()!),
    "mod+n": startSnippet,
    "mod+shift+s": () => current() && void saveToDisk(current()!),
    "mod+,": () => openSettings(),
  }),
  // Return pastes; in a field it is the field's (the search field pastes on submit, the name fields save).
  bindKeys({
    enter: () => {
      if (polishing() && !editing()) usePolish(true);
      else if (!typing()) void choose(current(), true);
    },
  }),
  // Escape steps back one thing at a time; ⌘↩ saves the editor or copies the selection.
  bindKeys(
    {
      escape: () => {
        if (naming()) naming.set(false);
        else if (titling()) titling.set(null);
        else if (editing()) editing.set(null);
        else if (polishing()) closePolish();
        else if (peek()) return peek.set(false);
        else if (marked().length > 1) return marked.set([]);
        else if (searching()) closeSearch();
        else return dismiss();
        focusPanel();
      },
      "mod+enter": () => (editing() ? commitEdit() : polishing() ? usePolish(false) : !typing() && void choose(current(), false)),
    },
    { when: "always" },
  ),
    ];
    return () => offs.forEach((off) => off());
  });
  effect(() => {
    if (!shown() || typing()) return;
    return bindKeys(
    {
      pageup: () => move(-8),
      pagedown: () => move(8),
      "alt+enter": () => void choose(current(), true, !settings().pastePlain),
      "mod+c": () => !typing() && void choose(current(), false),
      "mod+p": () => !typing() && targets().forEach((c) => togglePin(c.id)),
      // ⌘S: put the selected (or marked) clips in a collection, from a menu at the card.
      "mod+s": () => {
        if (typing() || targets().length === 0) return;
        const y = HEADER_HEIGHT + LIST_PAD + selectedTop() - scrollY() + 24;
        void Menu.popup(folderItems(targets()), { x: 24, y: Math.max(HEADER_HEIGHT, Math.min(PANEL.height - 60, y)) });
      },
      "mod+f": () => {
        if (typing()) return;
        searching.set(true);
      },
      "mod+backspace": () => (searching() ? query.set("") : !typing() && deleteTargets()),
      tab: () => !typing() && moveTab(1),
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`mod+${n}`, () => !typing() && void choose(visible()[n - 1], true)]),
      ),
    },
    { when: "always" },
    );
  });

  return (
    <View class="flex-1 bg-background/70" style={{ opacity: settings().opacity }}>
      {/* Title bar: the tabs after the window controls, and + to make a collection */}
      <View class="h-11 flex-row items-center pl-[76px] pr-2" desktop={{ windowDrag: true }}>
        {naming() ? (
          <Input
            autoFocus
            selectTextOnFocus
            testID="tab-name"
            defaultValue={newName}
            placeholder={renaming ? "新名称，回车确定" : "收藏夹名称，回车确定"}
            onChange={(e) => (newName = e.value)}
            onSubmit={commitFolder}
            onBlur={() => naming.set(false)}
            class="flex-1 h-7 rounded-full px-3 bg-accent text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        ) : titling() ? (
          <Input
            autoFocus
            selectTextOnFocus
            testID="title"
            placeholder="给这一项起个名字，回车确定"
            defaultValue={untracked(titling)?.title ?? ""}
            onChange={(e) => (draft = e.value)}
            onSubmit={commitTitle}
            onBlur={() => titling.set(null)}
            class="flex-1 h-7 rounded-full px-3 bg-accent text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        ) : searching() ? (
          <Input
            autoFocus
            testID="search"
            placeholder="搜索（多个词用空格隔开）"
            value={query()}
            onChange={(e) => query.set(e.value)}
            submitBehavior="submit"
            onSubmit={() => void choose(current(), true)}
            class="flex-1 h-7 rounded-full px-3 bg-accent text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        ) : polishing() && !editing() ? (
          <StyleChips />
        ) : (
          <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-0.5">
            {tabs().map((t) => (
              <View
                onPress={() => showTab(t.key)}
                onContextMenu={(e) => {
                  if (t.key !== "all") void Menu.popup(tabMenu(t), e.pagePosition);
                }}
                class={
                  filter() === t.key
                    ? "h-7 justify-center rounded-full px-2.5 bg-accent"
                    : "h-7 justify-center rounded-full px-2.5 hover:bg-accent"
                }
              >
                <Text
                  class={
                    filter() === t.key
                      ? "text-[13px] leading-[18px] font-medium text-foreground"
                      : "text-[13px] leading-[18px] text-muted-foreground"
                  }
                >
                  {t.label}
                </Text>
              </View>
            ))}
          </Scroll>
        )}
        {polishing() && !editing() ? null : (
        <View
          role="button"
          testID="new-folder"
          tooltip="新建"
          onPress={(e) =>
            void Menu.popup(
              [
                {
                  label: "新建收藏夹…",
                  onSelect: () => startNaming(),
                },
                { label: "新建文本片段…", shortcut: "mod+n", onSelect: startSnippet },
              ],
              e.pagePosition,
            )
          }
          class="w-7 h-7 ml-1 items-center justify-center rounded-full hover:bg-accent"
        >
          <Icon name="plus" size={15} color="muted-foreground" />
        </View>
        )}
      </View>
      {editing() ? (
        <Editor />
      ) : polishing() ? (
        <Polish />
      ) : visible().length > 0 ? (
        view() === "grid" ? (
          <List
            each={visible()}
            keyExtractor={(c) => c.id}
            ref={(r) => (list = r)}
            onScroll={(e) => scrollY.set(e.offset.y)}
            numColumns={GRID_COLUMNS}
            contentClass="py-1 px-2"
            class="flex-1"
          >
            {(item, index) => <Row item={item} index={index} list={() => list} />}
          </List>
        ) : (
          <List
            each={visible()}
            keyExtractor={(c) => c.id}
            ref={(r) => (list = r)}
            onScroll={(e) => scrollY.set(e.offset.y)}
            contentClass="py-1"
            class="flex-1"
          >
            {(item, index) => <Row item={item} index={index} list={() => list} />}
          </List>
        )
      ) : (
        <View class="flex-1 items-center justify-center gap-3">
          <Text class="text-2xl text-tertiary">(｡･ω･｡)</Text>
          <Text class="text-sm leading-[22px] text-muted-foreground">
            {history().length === 0 ? "复制点什么，它会出现在这里" : query().trim() ? "没有找到匹配的内容" : "这里还没有内容"}
          </Text>
        </View>
      )}
      {/* Bottom bar: the view switch, a few shortcuts (or what is going on: paused, picked, found), the settings */}
      <View class="h-9 flex-row items-center px-2">
        <View
          role="button"
          testID="view-switch"
          tooltip="切换视图"
          onPress={(e) =>
            void Menu.popup(
              VIEWS.map((v) => ({
                label: v.label,
                checked: view() === v.key,
                onSelect: () => {
                  scrollY.set(0);
                  saveSettings({ view: v.key });
                },
              })),
              e.pagePosition,
            )
          }
          class="w-7 h-7 items-center justify-center rounded-full hover:bg-accent"
        >
          <Icon name={view() === "grid" ? "grid" : "list"} size={15} color="muted-foreground" />
        </View>
        <View class="flex-1 flex-row items-center justify-center gap-3">
          {status() ? (
            <Text class="text-xs leading-[18px] text-muted-foreground">{status()}</Text>
          ) : (
            hintsToShow().map((h) => <Hint keys={h.keys} label={h.label} />)
          )}
        </View>
        <View
          role="button"
          testID="settings"
          tooltip="设置"
          onPress={(e) =>
            void Menu.popup(
              [
                { label: "透明度", disabled: true },
                ...OPACITIES.map((o) => ({
                  label: o === 1 ? "不透明" : `${Math.round(o * 100)}%`,
                  checked: Math.abs(settings().opacity - o) < 0.01,
                  onSelect: () => saveSettings({ opacity: o }),
                })),
                { type: "separator" as const },
                {
                  label: "默认以纯文本粘贴",
                  checked: settings().pastePlain,
                  onSelect: () => saveSettings({ pastePlain: !settings().pastePlain }),
                },
                {
                  label: "显示快捷键提示",
                  checked: settings().showHints,
                  onSelect: () => saveSettings({ showHints: !settings().showHints }),
                },
                { type: "separator" as const },
                { label: "设置…", shortcut: "mod+,", onSelect: () => openSettings() },
              ],
              e.pagePosition,
            )
          }
          class="w-7 h-7 items-center justify-center rounded-full hover:bg-accent"
        >
          <Icon name="settings" size={15} color="muted-foreground" />
        </View>
      </View>
    </View>
  );
}

/** The shortcuts the hint row teaches, in the order a new user needs them. */
const HINTS: { id: string; keys: string; label: string; strokes: string[] }[] = [
  { id: "select", keys: "↑↓", label: "选择", strokes: ["up", "down"] },
  { id: "paste", keys: "↩", label: "粘贴", strokes: ["enter"] },
  { id: "preview", keys: "空格", label: "预览", strokes: ["space"] },
  { id: "search", keys: "F", label: "搜索", strokes: ["f", "mod+f"] },
  { id: "tabs", keys: "←→", label: "切换收藏夹", strokes: ["left", "right", "tab"] },
  { id: "pin", keys: "⌘P", label: "收藏", strokes: ["mod+p"] },
  { id: "quick", keys: "⌘1-9", label: "快速粘贴", strokes: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `mod+${n}`) },
  { id: "file", keys: "⌘S", label: "放入收藏夹", strokes: ["mod+s"] },
  { id: "multi", keys: "⇧↑↓", label: "多选", strokes: ["shift+up", "shift+down"] },
  { id: "plain", keys: "⌥↩", label: "纯文本粘贴", strokes: ["alt+enter"] },
  { id: "edit", keys: "⌘E", label: "编辑", strokes: ["mod+e"] },
  { id: "title", keys: "⌘T", label: "标题", strokes: ["mod+t"] },
  { id: "polish", keys: "⌘R", label: "AI 润色", strokes: ["mod+r"] },
  { id: "undo", keys: "⌘Z", label: "撤销删除", strokes: ["mod+z"] },
  { id: "new", keys: "⌘N", label: "新建片段", strokes: ["mod+n"] },
];
/** A shortcut used this many times is learned and leaves the hint row. */
const LEARNED_AFTER = 3;
/** How many hints show at a time. */
const HINTS_SHOWN = 3;
const HINT_OF = new Map(HINTS.flatMap((h) => h.strokes.map((k) => [k, h.id] as const)));

/** The next few shortcuts not learned yet; none once all are (or the user hid the row). */
const hintsToShow = computed(() => {
  if (!settings().showHints) return [];
  const uses = settings().hintUses;
  const fresh = HINTS.filter((h) => (uses[h.id] ?? 0) < LEARNED_AFTER);
  // Once all are learned, the everyday three stay as a reminder.
  return (fresh.length > 0 ? fresh : HINTS.filter((h) => ["paste", "preview", "search"].includes(h.id))).slice(0, HINTS_SHOWN);
});

/** What the bottom bar says instead of the hints while something is going on. */
const status = computed(() => {
  if (editing()) return "⌘↩ 保存 · esc 取消";
  const p = polishing();
  if (p) return p.state === "error" ? "⌘R 重试 · esc 返回" : p.cached ? "←→ 换风格 · ⌘R 重新润色" : "←→ 换风格 · esc 返回";
  const parts = [
    settings().paused ? "已暂停记录" : "",
    marked().length > 1 ? `已选 ${marked().length} 项` : "",
    query().trim() ? `找到 ${visible().length} 项` : "",
  ].filter(Boolean);
  return parts.join("，");
});

/** Counts a use of a shortcut towards learning it. */
function learn(stroke: string): void {
  const id = HINT_OF.get(stroke);
  if (!id) return;
  const uses = settings().hintUses;
  const n = uses[id] ?? 0;
  if (n >= LEARNED_AFTER) return;
  saveSettings({ hintUses: { ...uses, [id]: n + 1 } });
}

/** `keymap.bind` that counts each shortcut used towards its hint. */
function bindKeys(map: Record<string, (e: { keystroke: string }) => unknown>, options?: KeyBindingOptions) {
  const taught = Object.fromEntries(
    Object.entries(map).map(([k, fn]) => [
      k,
      (e: { keystroke: string }) => {
        learn(k);
        fn(e);
      },
    ]),
  );
  return keymap.bind(taught, options);
}

/** How opaque the panel can be made (the settings button). */
const OPACITIES = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

function Hint(props: { keys: string; label: string }) {
  return (
    <View class="flex-row items-center gap-1">
      <View class="h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 bg-accent">
        <Text class="text-[11px] leading-4 text-muted-foreground">{props.keys}</Text>
      </View>
      <Text class="text-xs leading-[18px] text-muted-foreground">{props.label}</Text>
    </View>
  );
}

const VIEWS: { key: Settings["view"]; label: string }[] = [
  { key: "compact", label: "简洁列表" },
  { key: "rich", label: "丰富列表" },
  { key: "grid", label: "网格视图" },
];

/** Pastes the newest clip as plain text into the app in front, without opening the panel. */
async function pasteLatestPlain(): Promise<void> {
  const clip = history().find((c) => c.kind !== "image");
  if (!clip) return;
  await copyToClipboard(clip, true);
  const result = await pasteIntoFrontApp();
  console.info(`PasteBox: newest clip as plain text: ${result}`);
}


function App() {
  void loadPolishCache();
  load().then(() =>
    startMonitor(500, async () => {
      if (!ICONS_DIR) return { private: false };
      const o = await frontSource(ICONS_DIR);
      // Apps the user chose not to record are skipped as private ones are.
      const ignored = o.source !== undefined && settings().ignoredApps.some((a) => a.id === o.source!.id);
      return { source: o.source, private: o.private || ignored };
    }),
  );
  // Old clips go by themselves when a retention is set.
  setInterval(prune, 60 * 60 * 1000);
  warmUp();
  // Find the AI tools in the background, so the settings list them by the time they are opened.
  setTimeout(() => void findTools(allCommands()), 5_000);
  startUpdateChecks();
  Application.launchAtLogin().then((on) => atLogin.set(on)).catch(() => {});
  // A crash of the engine would otherwise stop the recording until someone notices.
  restartOnCrash();
  Application.on("quit", stopRestartOnCrash);

  // However the panel closes (a choice, Escape, a click elsewhere), note what was selected and when.
  let wasShown = false;
  effect(() => {
    const open = shown();
    if (wasShown && !open)
      lastClose = { at: Date.now(), id: selectedId, filter: untracked(filter), newest: untracked(history)[0]?.id };
    wasShown = open;
  });

  GlobalShortcut.register(HOTKEY, togglePanel).then((ok) => {
    if (!ok) console.warn(`PasteBox: ${HOTKEY} is taken by another app`);
  });
  GlobalShortcut.register(PASTE_LATEST_HOTKEY, pasteLatestPlain).then((ok) => {
    if (!ok) console.warn(`PasteBox: ${PASTE_LATEST_HOTKEY} is taken by another app`);
  });
  GlobalShortcut.register(PAUSE_HOTKEY, () => saveSettings({ paused: !settings().paused })).then((ok) => {
    if (!ok) console.warn(`PasteBox: ${PAUSE_HOTKEY} is taken by another app`);
  });
  // Opening the app again (Finder, Spotlight, `open`) shows the panel too.
  Application.on("reopen", () => {
    if (!shown()) void togglePanel();
  });

  effect(() => {
    const s = settings();
    Tray.set({
      icon: "data:image/svg+xml;utf8," +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>',
        ),
      tooltip: "PasteBox",
      menu: [
        { label: "打开剪贴板历史", shortcut: HOTKEY, onSelect: togglePanel },
        { type: "separator" },
        { label: "以纯文本粘贴最近一项", shortcut: PASTE_LATEST_HOTKEY, onSelect: () => void pasteLatestPlain() },
        { label: "暂停记录", shortcut: PAUSE_HOTKEY, checked: s.paused, onSelect: () => saveSettings({ paused: !s.paused }) },
        { label: "选择后自动粘贴", checked: s.autoPaste, onSelect: () => saveSettings({ autoPaste: !s.autoPaste }) },
        { label: "开机时启动", checked: atLogin(), onSelect: toggleLaunchAtLogin },
        { label: "授予辅助功能权限…", onSelect: () => void openAccessibilitySettings() },
        { label: "设置…", onSelect: () => openSettings() },
        { type: "separator" },
        pendingUpdate()
          ? { label: `重启以更新到 ${pendingUpdate()}`, onSelect: restartToUpdate }
          : { label: "检查更新…", onSelect: checkNow },
        { type: "separator" },
        { label: "清空历史（保留收藏和收藏夹）", onSelect: clearUnpinned },
        { type: "separator" },
        { label: "退出 PasteBox", shortcut: "mod+q", onSelect: () => Application.quit() },
      ],
    });
  });

  // Keep the bubble at the selected row as the selection moves and the list scrolls.
  effect(() => {
    const o = bubbleOrigin();
    if (bubbleOpen()) bubbleRef?.setBounds({ origin: o, animated: false });
  });

  return (
    <>
    <Window
      id="panel"
      kind="panel"
      title="PasteBox"
      open={shown()}
      onOpenChange={(e) => shown.set(e.open)}
      defaultSize={PANEL}
      defaultPosition={panelOrigin() ?? "center"}
      ref={(w) => {
        panelRef = w;
        const o = panelOrigin();
        if (o) w.setBounds({ origin: o, animated: false });
      }}
      titleBar={{ style: "hidden" }}
      level="floating"
      workspaces="all"
      backdrop={settings().opacity < 1 ? "none" : "popover"}
      transparent={settings().opacity < 1}
      taskbar={false}
      resizable={false}
      minimizable={false}
      maximizable={false}
      focusable
      activate
      onFocusChange={(e) => console.info(`PasteBox: panel ${e.focused ? "has" : "lost"} the keyboard focus`)}
      closeOnBlur
    >
      <Panel />
    </Window>
    <Window
      id="preview"
      kind="panel"
      title="预览"
      parent="panel"
      open={bubbleOpen()}
      defaultPosition={untracked(bubbleOrigin)}
      ref={(w) => {
        bubbleRef = w;
        w.setBounds({ origin: untracked(bubbleOrigin), animated: false });
      }}
      frame="none"
      sizeToContent
      transparent
      backdrop="none"
      level="floating"
      workspaces="all"
      taskbar={false}
      resizable={false}
      movable={false}
      focusable={false}
      activate={false}
      closeOnBlur={false}
    >
      <Bubble />
    </Window>
    <Window
      id="settings"
      kind="normal"
      title="PasteBox 设置"
      open={settingsOpen()}
      onOpenChange={(e) => settingsOpen.set(e.open)}
      defaultSize={{ width: 720, height: 600 }}
      defaultPosition="center"
      titleBar={{ style: "hidden" }}
      resizable={false}
      maximizable={false}
      focusable
      activate
    >
      <SettingsView />
    </Window>
    </>
  );
}

mount(App);
