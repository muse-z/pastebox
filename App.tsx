import { Image, List, Text, View, computed, effect, keymap, mount, signal, untracked } from "nsh";
import type { ListRef } from "nsh";
import { Application, GlobalShortcut, Menu, Tray, Window, displays } from "nsh/desktop";
import type { WindowRef } from "nsh/desktop";
import { cursorAndFrontApp, openAccessibilitySettings, returnToApp, warmUp } from "./paste";
import { placeAtCursor } from "./place";
import {
  type Clip,
  type ClipKind,
  clearUnpinned,
  copyToClipboard,
  filter,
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
let lastClose: { at: number; id: string | undefined; filter: ReturnType<typeof filter> } | null = null;

const KIND_LABEL: Record<ClipKind, string> = {
  text: "文本",
  link: "链接",
  color: "颜色",
  code: "代码",
  file: "文件",
  image: "图片",
};

const FILTERS: { key: "all" | "pinned" | ClipKind; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pinned", label: "置顶" },
  { key: "text", label: "文本" },
  { key: "link", label: "链接" },
  { key: "code", label: "代码" },
  { key: "image", label: "图片" },
  { key: "file", label: "文件" },
];

const PANEL = { width: 760, height: 480 };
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
  const restore = lastClose && Date.now() - lastClose.at < RESTORE_SELECTION_MS ? lastClose : null;
  filter.set(restore ? restore.filter : "all");
  const i = restore?.id ? visible().findIndex((c) => c.id === restore.id) : -1;
  select(Math.max(0, i));
  const { cursor, frontApp } = await cursorAndFrontApp();
  previousApp = frontApp;
  panelOrigin.set(cursor ? placeAtCursor(cursor, PANEL, displays()) : null);
  shown.set(true);
  // The window may be reused rather than made anew: move it there too.
  const o = panelOrigin();
  if (o) panelRef?.setBounds({ origin: o, animated: false });
  focusPanel();
  console.info(`PasteBox: cursor ${JSON.stringify(cursor)} → panel at ${JSON.stringify(o)}`);
  setTimeout(() => {
    const b = panelRef?.state()?.bounds;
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

function KindBadge(props: { kind: ClipKind }) {
  return (
    <View class="rounded px-1.5 py-0.5 bg-muted">
      <Text class="text-[10px] text-muted-foreground">{KIND_LABEL[props.kind]}</Text>
    </View>
  );
}

function Row(props: { item: () => Clip; index: () => number; list: () => ListRef | undefined }) {
  const active = () => props.index() === selected();
  return (
    <View
      onPress={() => {
        if (active()) void choose(props.item());
        else select(props.index());
      }}
      onContextMenu={(e) => {
        select(props.index());
        void Menu.popup(
          [
            { label: "粘贴", onSelect: () => void choose(props.item(), true) },
            { label: "仅复制", onSelect: () => void choose(props.item(), false) },
            { label: props.item().pinned ? "取消置顶" : "置顶", onSelect: () => togglePin(props.item().id) },
            { type: "separator" },
            { label: "删除", onSelect: () => remove(props.item().id) },
          ],
          e.pagePosition,
        );
      }}
      class={active() ? "flex-row items-center gap-2 mx-2 px-2.5 py-2 rounded-md bg-primary" : "flex-row items-center gap-2 mx-2 px-2.5 py-2 rounded-md"}
    >
      <Text class={active() ? "w-4 text-xs text-primary-foreground/70" : "w-4 text-xs text-muted-foreground"}>
        {props.index() < 9 ? String(props.index() + 1) : ""}
      </Text>
      {props.item().kind === "color" ? (
        <View class="w-3.5 h-3.5 rounded-sm border border-border" style={{ backgroundColor: props.item().text.trim() }} />
      ) : null}
      {props.item().kind === "image" ? (
        <Image src={props.item().text} class="w-6 h-6 rounded-sm" style={{ objectFit: "cover" }} />
      ) : null}
      <Text class={active() ? "flex-1 line-clamp-1 text-sm text-primary-foreground" : "flex-1 line-clamp-1 text-sm text-foreground"}>
        {title(props.item())}
      </Text>
      {props.item().pinned ? <Text class={active() ? "text-xs text-primary-foreground" : "text-xs text-amber-500"}>★</Text> : null}
    </View>
  );
}

function Preview() {
  return (
    <View class="flex-1 p-4 gap-3">
      {current() ? (
        <>
          <View class="flex-row items-center gap-2">
            <KindBadge kind={current()!.kind} />
            <Text class="text-xs text-muted-foreground">{relTime(current()!.usedAt)}</Text>
            <View class="flex-1" />
            <Text class="text-xs text-muted-foreground">
              {current()!.kind === "image" ? "" : `${current()!.text.length} 字符`}
            </Text>
          </View>
          <View class="flex-1 rounded-lg border border-border bg-background p-3 overflow-hidden">
            {current()!.kind === "image" ? (
              <Image src={current()!.text} class="flex-1" style={{ objectFit: "contain" }} />
            ) : current()!.kind === "color" ? (
              <View class="flex-1 gap-3">
                <View class="flex-1 rounded-md" style={{ backgroundColor: current()!.text.trim() }} />
                <Text class="text-base font-mono text-foreground">{current()!.text.trim()}</Text>
              </View>
            ) : (
              <Text
                class={current()!.kind === "code" ? "text-xs font-mono text-foreground" : "text-sm text-foreground"}
                style={{ numberOfLines: 24 }}
              >
                {current()!.kind === "file"
                  ? current()!.text.split("\n").map((u) => decodeURIComponent(u.replace(/^file:\/\//, ""))).join("\n")
                  : current()!.text.slice(0, 5000)}
              </Text>
            )}
          </View>
          <View class="flex-row gap-2">
            <ActionButton label="粘贴 ↩" primary onPress={() => void choose(current(), true)} />
            <ActionButton label="复制 ⌘C" onPress={() => void choose(current(), false)} />
            <ActionButton label={current()!.pinned ? "取消置顶 ⌘P" : "置顶 ⌘P"} onPress={() => togglePin(current()!.id)} />
            <View class="flex-1" />
            <ActionButton label="删除 ⌘⌫" onPress={() => remove(current()!.id)} />
          </View>
        </>
      ) : (
        <View class="flex-1 items-center justify-center gap-2">
          <Text class="text-4xl">📋</Text>
          <Text class="text-sm text-muted-foreground">
            {history().length === 0 ? "复制点什么，它会出现在这里" : "没有匹配的记录"}
          </Text>
        </View>
      )}
    </View>
  );
}

function ActionButton(props: { label: string; primary?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      class={
        props.primary
          ? "rounded-md px-3 py-1.5 bg-primary active:bg-primary/80"
          : "rounded-md px-3 py-1.5 bg-muted active:bg-muted/70"
      }
    >
      <Text class={props.primary ? "text-xs text-primary-foreground" : "text-xs text-foreground"}>{props.label}</Text>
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

  keymap.bind(
    {
      up: () => move(-1),
      down: () => move(1),
      pageup: () => move(-8),
      pagedown: () => move(8),
      enter: () => void choose(current(), true),
      "mod+enter": () => void choose(current(), false),
      "mod+c": () => void choose(current(), false),
      "mod+p": () => current() && togglePin(current()!.id),
      "mod+backspace": () => current() && remove(current()!.id),
      tab: () => {
        const i = FILTERS.findIndex((f) => f.key === filter());
        filter.set(FILTERS[(i + 1) % FILTERS.length].key);
      },
      escape: dismiss,
      ...Object.fromEntries(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`mod+${n}`, () => void choose(visible()[n - 1], true)]),
      ),
    },
    { when: "always" },
  );

  return (
    <View class="flex-1 bg-background/80">
      {/* Header: drag area and filters, starting after the window controls (traffic lights) */}
      <View class="pl-[76px] pr-3 pt-2.5 pb-2" desktop={{ windowDrag: true }}>
        <View class="flex-row gap-1.5">
          {FILTERS.map((f) => (
            <View
              onPress={() => filter.set(f.key)}
              class={filter() === f.key ? "rounded-full px-2.5 py-0.5 bg-primary" : "rounded-full px-2.5 py-0.5 bg-muted"}
            >
              <Text class={filter() === f.key ? "text-xs text-primary-foreground" : "text-xs text-muted-foreground"}>
                {f.label}
              </Text>
            </View>
          ))}
          <View class="flex-1" />
          <Text class="text-xs text-muted-foreground self-center">{`${visible().length} / ${history().length}`}</Text>
        </View>
      </View>
      <View class="h-px bg-border" />
      {/* Body: list and preview */}
      <View class="flex-1 flex-row">
        <View class="w-[300px] border-r border-border">
          <List
            each={visible()}
            keyExtractor={(c) => c.id}
            ref={(r) => (list = r)}
            contentClass="py-2 gap-0.5"
            class="flex-1"
          >
            {(item, index) => <Row item={item} index={index} list={() => list} />}
          </List>
        </View>
        <Preview />
      </View>
      <View class="h-px bg-border" />
      <View class="flex-row px-3 py-1.5 gap-4">
        <Text class="text-[11px] text-muted-foreground">↑↓ 选择</Text>
        <Text class="text-[11px] text-muted-foreground">↩ 粘贴</Text>
        <Text class="text-[11px] text-muted-foreground">⌘1-9 快速粘贴</Text>
        <Text class="text-[11px] text-muted-foreground">⇥ 切换分类</Text>
        <Text class="text-[11px] text-muted-foreground">esc 关闭</Text>
        <View class="flex-1" />
        {settings().paused ? <Text class="text-[11px] text-amber-500">已暂停记录</Text> : null}
      </View>
    </View>
  );
}

function App() {
  load().then(() => startMonitor());
  warmUp();

  // However the panel closes (a choice, Escape, a click elsewhere), note what was selected and when.
  let wasShown = false;
  effect(() => {
    const open = shown();
    if (wasShown && !open) lastClose = { at: Date.now(), id: selectedId, filter: untracked(filter) };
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
        { label: "授予辅助功能权限…", onSelect: () => void openAccessibilitySettings() },
        { type: "separator" },
        { label: "清空历史（保留置顶）", onSelect: clearUnpinned },
        { type: "separator" },
        { label: "退出 PasteBox", shortcut: "mod+q", onSelect: () => Application.quit() },
      ],
    });
  });

  return (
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
      backdrop="popover"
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
  );
}

mount(App);
