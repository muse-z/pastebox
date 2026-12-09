import { Image, List, Scroll, Text, View, computed, effect, keymap, mount, signal, token, untracked } from "nsh";
import type { ListRef, Tokens } from "nsh";
import { Input } from "nsh/base";
import { Application, GlobalShortcut, Menu, Tray, Window, displays } from "nsh/desktop";
import type { WindowRef } from "nsh/desktop";
import process from "process";
import { cursorAndFrontApp, frontSource, openAccessibilitySettings, returnToApp, warmUp } from "./paste";
import { placeAtCursor } from "./place";
import { checkNow, pendingUpdate, restartToUpdate, startUpdateChecks } from "./updates";
import {
  type Clip,
  type Settings,
  clearUnpinned,
  copyToClipboard,
  addFolder,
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

const HOTKEY = "mod+shift+b";

const shown = signal(false);
const selected = signal(0);
const current = computed<Clip | undefined>(() => visible()[selected()]);
/** The selected clip's id: the selection follows the clip when the list changes around it. */
let selectedId: string | undefined;

/** Selects the clip at `index` of the visible list. */
function select(index: number): void {
  selected.set(index);
  selectedId = visible()[index]?.id;
}

/** Reopening the panel within this time goes back to the clip (and filter) selected when it closed. */
const RESTORE_SELECTION_MS = 60_000;
/** What was selected when the panel last closed. */
let lastClose: { at: number; id: string | undefined; filter: ReturnType<typeof filter>; newest: string | undefined } | null =
  null;

/** The tabs: everything, the favorites, then the user's collections. */
const tabs = computed(() => [
  { key: "all", label: "全部" },
  { key: "pinned", label: "收藏" },
  ...folders().map((f) => ({ key: f.id, label: f.name })),
]);
/** Whether the name of a new collection is being typed (the + button). */
const naming = signal(false);
/** Whether the search field shows (the F key); what it holds is `query`. */
const searching = signal(false);

/** Hides the search field and shows every clip again. */
function closeSearch(): void {
  searching.set(false);
  query.set("");
}
let newName = "";

/** The menu items that put a clip in a collection (or take it out), and one to make a new collection. */
function folderItems(clip: Clip) {
  return [
    ...folders().map((f) => ({
      label: `放入「${f.name}」`,
      checked: clip.folder === f.id,
      onSelect: () => setFolder(clip.id, clip.folder === f.id ? undefined : f.id),
    })),
    {
      label: "新建收藏夹…",
      onSelect: () => {
        newName = "";
        searching.set(false);
        naming.set(true);
      },
    },
  ];
}

/** Shows the tab `delta` places from the current one (the left and right arrows). */
function moveTab(delta: number): void {
  const list = tabs();
  const i = Math.max(0, list.findIndex((t) => t.key === filter()));
  filter.set(list[(i + delta + list.length) % list.length].key);
}

/** Makes the collection whose name was typed, and shows it. */
function commitFolder(): void {
  if (!naming()) return;
  naming.set(false);
  const id = addFolder(newName);
  newName = "";
  if (id) filter.set(id);
  focusPanel();
}

const PANEL = { width: 320, height: 480 };
/** A card's inner width: the panel without the list's padding and the card's border. */
const CARD_WIDTH = PANEL.width - 24 - 4;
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
  // Back to the last selection only when nothing was copied since: a new clip is what the user wants to see first.
  const restore =
    lastClose && Date.now() - lastClose.at < RESTORE_SELECTION_MS && history()[0]?.id === lastClose.newest ? lastClose : null;
  naming.set(false);
  closeSearch();
  filter.set(restore && tabs().some((t) => t.key === restore.filter) ? restore.filter : "all");
  const i = restore?.id ? visible().findIndex((c) => c.id === restore.id) : -1;
  select(Math.max(0, i));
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

/** Hides the panel, copies the clip and, when enabled, pastes it into the app that was in front. */
async function choose(clip: Clip | undefined, paste = settings().autoPaste): Promise<void> {
  if (!clip) return;
  const t0 = Date.now();
  const app = previousApp;
  previousApp = null;
  // Hide first, so the panel goes away at once while the copy and the switch back happen.
  shown.set(false);
  await copyToClipboard(clip);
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
  if (view() === "rich") return lines > 2 || textWidth(t) > 30;
  return lines > 4 || textWidth(t) > 30;
}

/** A card's height with the gap under it: the bubble is placed by the cards above the selected one. */
function rowHeight(clip: Clip): number {
  if (clip.kind === "image") return view() === "rich" ? 8 + 4 + 24 + 16 + 64 : 8 + 4 + imageHeight(clip);
  return view() === "rich" ? 8 + 4 + 24 + 16 + 44 : 8 + 4 + 24 + 22 + 6 + 18;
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

/** How tall a picture's card is: the picture fills the card's width, within limits. */
function imageHeight(clip: Clip): number {
  const size = clip.size;
  if (!size?.width || !size.height) return 120;
  return Math.round(Math.max(72, Math.min(200, (CARD_WIDTH * size.height) / size.width)));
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

const CARD = "flex-1 rounded-(--radius) border-2 bg-card px-3 py-3 gap-1.5";
const CARD_RICH = "flex-1 flex-row items-center gap-3 rounded-(--radius) border-2 bg-card px-3 py-3";
const CARD_TILE = "flex-1 rounded-(--radius) border-2 bg-card p-2.5 gap-1.5";

function Row(props: { item: () => Clip; index: () => number; list: () => ListRef | undefined }) {
  const active = () => props.index() === selected();
  const clip = () => props.item();
  return (
    <View
      onPress={() => {
        if (active()) void choose(clip());
        else select(props.index());
      }}
      onContextMenu={(e) => {
        select(props.index());
        void Menu.popup(
          [
            { label: "粘贴", onSelect: () => void choose(clip(), true) },
            { label: "仅复制", onSelect: () => void choose(clip(), false) },
            { label: clip().pinned ? "取消收藏" : "收藏", onSelect: () => togglePin(clip().id) },
            { type: "separator" as const },
            ...folderItems(clip()),
            { type: "separator" as const },
            { label: "删除", onSelect: () => remove(clip().id) },
          ],
          e.pagePosition,
        );
      }}
      class={view() === "grid" ? "flex-1 px-1 pb-2" : "px-3 pb-2"}
      style={{ height: view() === "grid" ? TILE_HEIGHT : rowHeight(clip()) }}
    >
      {clip().kind === "image" && view() !== "rich" ? (
        <View
          class={
            active()
              ? "flex-1 rounded-(--radius) border-2 overflow-hidden bg-card border-primary"
              : "flex-1 rounded-(--radius) border-2 overflow-hidden bg-card border-card"
          }
        >
          <Image src={clip().text} class="flex-1" style={{ objectFit: "cover" }} />
        </View>
      ) : view() === "rich" ? (
        <View class={active() ? `${CARD_RICH} border-primary` : `${CARD_RICH} border-card`}>
          <SourceIcon clip={clip} size={32} />
          <View class="flex-1">
            {/* Over a picture the time floats in the corner, so the picture centers in the whole card. */}
            <View
              class={
                clip().kind === "image"
                  ? "absolute top-0 right-0 z-10 h-4 flex-row items-center gap-1"
                  : "h-4 flex-row items-center justify-end gap-1"
              }
            >
              {clip().pinned ? <Icon name="star" size={11} color="warning" /> : null}
              <Text class="text-[11px] leading-4 text-tertiary">{clockTime(clip().usedAt)}</Text>
            </View>
            {clip().kind === "image" ? (
              <Image src={clip().text} class="h-20 rounded-md" style={{ objectFit: "contain", objectPosition: "center" }} />
            ) : (
              <Text
                class={
                  clip().kind === "code"
                    ? "h-11 text-[13px] leading-[22px] font-mono text-foreground"
                    : "h-11 text-sm leading-[22px] text-foreground"
                }
                style={{ numberOfLines: 2 }}
              >
                {clip().kind === "file" ? title(clip()) : clip().text.trim().slice(0, 300)}
              </Text>
            )}
          </View>
        </View>
      ) : view() === "grid" ? (
        <View class={active() ? `${CARD_TILE} border-primary` : `${CARD_TILE} border-card`}>
          {clip().kind === "color" ? (
            <View class="flex-1 rounded-lg border border-border" style={{ backgroundColor: clip().text.trim() }} />
          ) : (
            <Text class="flex-1 text-[13px] leading-5 text-foreground" style={{ numberOfLines: 4 }}>
              {clip().kind === "file" ? title(clip()) : clip().text.trim().slice(0, 300)}
            </Text>
          )}
          <View class="h-4 flex-row items-center gap-1">
            {clip().source ? <SourceIcon clip={clip} size={15} /> : null}
            <Text class="text-[11px] leading-4 text-tertiary">{clockTime(clip().usedAt)}</Text>
            {clip().pinned ? <Icon name="star" size={11} color="warning" /> : null}
          </View>
        </View>
      ) : (
      <View class={active() ? `${CARD} border-primary` : `${CARD} border-card`}>
        {clip().kind === "color" ? (
          <View class="h-[22px] flex-row items-center gap-2">
            <View class="w-4 h-4 rounded-full border border-border" style={{ backgroundColor: clip().text.trim() }} />
            <Text class="text-sm leading-[22px] font-mono text-foreground">{clip().text.trim()}</Text>
          </View>
        ) : (
          <Text class="h-[22px] line-clamp-1 text-sm leading-[22px] text-foreground">{title(clip())}</Text>
        )}
        <View class="h-[18px] flex-row items-center gap-1.5">
          <Text class="text-xs leading-[18px] text-muted-foreground">{`${footnote(clip())} · ${relTime(clip().usedAt)}`}</Text>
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

const bubbleOpen = computed(() => shown() && panelAt() !== null && needsBubble(current()));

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
    <View class="w-[360px] rounded-(--radius) border border-border bg-card p-3 gap-2" style={{ opacity: settings().opacity }}>
      {clip()?.kind === "image" ? (
        <Image src={clip()!.text} class="rounded-(--radius)" style={{ height: imageHeight(), objectFit: "contain" }} />
      ) : (
        <Text
          class={
            clip()?.kind === "code"
              ? "text-xs leading-[18px] font-mono text-foreground"
              : "text-sm leading-[22px] text-foreground"
          }
          style={{ numberOfLines: 14 }}
        >
          {clip()?.kind === "file"
            ? clip()!.text.split("\n").map((u) => decodeURIComponent(u.replace(/^file:\/\//, ""))).join("\n")
            : (clip()?.text.trim().slice(0, 3000) ?? "")}
        </Text>
      )}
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

  // Each time the panel opens, bring the selected clip into view.
  effect(() => {
    if (!shown()) return;
    const i = untracked(selected);
    setTimeout(() => list?.scrollToIndex({ index: i, animated: false, viewPosition: 0.5 }), 0);
  });

  // The arrows repeat while held. While a collection's name is typed, the keys belong to the input.
  keymap.bind(
    {
      up: () => !naming() && move(-1),
      down: () => !naming() && move(1),
    },
    { when: "always", repeat: true },
  );
  // Left and right move the caret while a field is typed in, and change tab otherwise. F opens the search.
  keymap.bind({ left: () => moveTab(-1), right: () => moveTab(1) }, { repeat: true });
  keymap.bind({
    f: () => {
      naming.set(false);
      searching.set(true);
    },
  });
  keymap.bind(
    {
      pageup: () => !naming() && move(-8),
      pagedown: () => !naming() && move(8),
      enter: () => (naming() ? commitFolder() : void choose(current(), true)),
      "mod+enter": () => !naming() && void choose(current(), false),
      "mod+c": () => !naming() && void choose(current(), false),
      "mod+p": () => !naming() && current() && togglePin(current()!.id),
      // ⌘S: put the selected clip in a collection, from a menu at its card.
      "mod+s": () => {
        if (naming() || !current()) return;
        const y = HEADER_HEIGHT + LIST_PAD + selectedTop() - scrollY() + 24;
        void Menu.popup(folderItems(current()!), { x: 24, y: Math.max(HEADER_HEIGHT, Math.min(PANEL.height - 60, y)) });
      },
      "mod+f": () => {
        naming.set(false);
        searching.set(true);
      },
      "mod+backspace": () => (searching() ? query.set("") : !naming() && current() && remove(current()!.id)),
      tab: () => !naming() && moveTab(1),
      escape: () => {
        if (naming()) naming.set(false);
        else if (searching()) closeSearch();
        else return dismiss();
        focusPanel();
      },
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`mod+${n}`, () => !naming() && void choose(visible()[n - 1], true)]),
      ),
    },
    { when: "always" },
  );

  return (
    <View class="flex-1 bg-background" style={{ opacity: settings().opacity }}>
      {/* Title bar: the tabs after the window controls, and + to make a collection */}
      <View class="h-11 flex-row items-center pl-[76px] pr-2" desktop={{ windowDrag: true }}>
        {naming() ? (
          <Input
            autoFocus
            placeholder="收藏夹名称，回车确定"
            onChange={(e) => (newName = e.value)}
            onSubmit={commitFolder}
            onBlur={() => naming.set(false)}
            class="flex-1 h-7 rounded-full px-3 bg-accent text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        ) : searching() ? (
          <Input
            autoFocus
            testID="search"
            placeholder="搜索"
            value={query()}
            onChange={(e) => query.set(e.value)}
            class="flex-1 h-7 rounded-full px-3 bg-accent text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        ) : (
          <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-0.5">
            {tabs().map((t) => (
              <View
                onPress={() => filter.set(t.key)}
                onContextMenu={(e) => {
                  if (t.key === "all" || t.key === "pinned") return;
                  void Menu.popup(
                    [
                      {
                        label: `删除收藏夹「${t.label}」`,
                        onSelect: () => {
                          if (filter() === t.key) filter.set("all");
                          removeFolder(t.key);
                        },
                      },
                    ],
                    e.pagePosition,
                  );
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
        <View
          role="button"
          testID="new-folder"
          tooltip="新建收藏夹"
          onPress={() => {
            newName = "";
            naming.set(!naming());
          }}
          class="w-7 h-7 ml-1 items-center justify-center rounded-full hover:bg-accent"
        >
          <Icon name="plus" size={15} color="muted-foreground" />
        </View>
      </View>
      {visible().length > 0 ? (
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
      {/* Key hints, a guide for new users; × hides them, the settings menu shows them again */}
      {settings().showHints ? (
        <View class="mx-3 mb-1 flex-row items-center gap-x-3 gap-y-1 flex-wrap rounded-(--radius) bg-card px-3 py-2">
          <Hint keys="↑↓" label="选择" />
          <Hint keys="↩" label="粘贴" />
          <Hint keys="←→" label="收藏夹" />
          <Hint keys="F" label="搜索" />
          <Hint keys="⌘P" label="收藏" />
          <Hint keys="⌘S" label="放入收藏夹" />
          <Hint keys="⌘1-9" label="快速粘贴" />
          <Hint keys="esc" label="关闭" />
          <View
            role="button"
            testID="hide-hints"
            tooltip="不再显示（可在设置里打开）"
            onPress={() => saveSettings({ showHints: false })}
            class="absolute top-1 right-1 w-5 h-5 items-center justify-center rounded-full hover:bg-accent"
          >
            <Icon name="x" size={11} color="tertiary" />
          </View>
        </View>
      ) : null}
      {/* Bottom bar: the view switch, and how many clips there are */}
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
        <View class="flex-1 items-center">
          <Text class="text-xs leading-[18px] text-muted-foreground">
            {settings().paused ? `已暂停 · ${visible().length.toLocaleString()} 个项目` : `${visible().length.toLocaleString()} 个项目`}
          </Text>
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
                  label: "显示快捷键提示",
                  checked: settings().showHints,
                  onSelect: () => saveSettings({ showHints: !settings().showHints }),
                },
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

/** Whether the system opens PasteBox at login, as it says (read at start and after each change). */
const atLogin = signal(false);

function App() {
  load().then(() => startMonitor(500, async () => (ICONS_DIR ? frontSource(ICONS_DIR) : { private: false })));
  warmUp();
  startUpdateChecks();
  Application.launchAtLogin().then((on) => atLogin.set(on)).catch(() => {});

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
        { label: "暂停记录", checked: s.paused, onSelect: () => saveSettings({ paused: !s.paused }) },
        { label: "选择后自动粘贴", checked: s.autoPaste, onSelect: () => saveSettings({ autoPaste: !s.autoPaste }) },
        {
          label: "开机时启动",
          checked: atLogin(),
          onSelect: () => {
            const on = !atLogin();
            Application.setLaunchAtLogin(on)
              .then(() => Application.launchAtLogin())
              .then((now) => atLogin.set(now))
              .catch((e) => console.warn("PasteBox: could not change launch at login", e));
          },
        },
        { label: "授予辅助功能权限…", onSelect: () => void openAccessibilitySettings() },
        { type: "separator" },
        pendingUpdate()
          ? { label: `重启以更新到 ${pendingUpdate()}`, onSelect: restartToUpdate }
          : { label: "检查更新…", onSelect: checkNow },
        { type: "separator" },
        { label: "清空历史（保留置顶）", onSelect: clearUnpinned },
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
    </>
  );
}

mount(App);
