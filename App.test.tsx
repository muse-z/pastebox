import { expect, open, test } from "nsh/test";
import { isImageFile } from "./images";
import { classify } from "./store";

test("classifies clipboard text", () => {
  expect(classify("https://nsh.dev/zh-CN")).toBe("link");
  expect(classify("#ff8800")).toBe("color");
  expect(classify("const a = 1;\nconsole.log(a);")).toBe("code");
  expect(classify("hello world")).toBe("text");
});

test("app starts without errors", async () => {
  const app = await open("./App.tsx");
  expect(app).toBeTruthy();
});

import { placeAtCursor } from "./place";

const display = (x: number, w: number, primary: boolean) => ({
  id: String(x), name: "", primary, scaleFactor: 2, cutouts: [],
  bounds: { origin: { x, y: 0 }, size: { width: w, height: 1000 } },
  visibleBounds: { origin: { x, y: 25 }, size: { width: w, height: 900 } },
});
const size = { width: 760, height: 480 };
const screens = [display(0, 1600, true), display(1600, 1920, false)];

test("panel opens just below-right of the cursor", () => {
  expect(placeAtCursor({ x: 100, y: 100 }, size, screens)).toEqual({ x: 108, y: 108 });
});

test("panel flips left/up near the screen's edges", () => {
  expect(placeAtCursor({ x: 1500, y: 800 }, size, screens)).toEqual({ x: 732, y: 312 });
});

test("panel stays on the display the cursor is on", () => {
  const p = placeAtCursor({ x: 1610, y: 5 }, size, screens);
  expect(p).toEqual({ x: 1618, y: 25 });
});

test("recognizes copied image files", () => {
  if (!isImageFile("file:///tmp/a/b.JPG") || !isImageFile("file:///x.png")) throw new Error("image files not recognized");
  if (isImageFile("file:///x.pdf") || isImageFile("file:///dir")) throw new Error("non-image recognized as image");
});

import { add, addFolder, clearUnpinned, filter, folders, history, removeFolder, setFolder, togglePin, visible } from "./store";

test("a collection holds the clips put in it, and keeps them when history is cleared", () => {
  add("text", "keep me");
  add("text", "drop me");
  const id = addFolder("  工作  ")!;
  expect(folders().map((f) => f.name)).toEqual(["工作"]);
  expect(addFolder("工作")).toBe(id);
  expect(addFolder("   ")).toBe(undefined);
  setFolder(history().find((c) => c.text === "keep me")!.id, id);
  filter.set(id);
  expect(visible().map((c) => c.text)).toEqual(["keep me"]);
  clearUnpinned();
  expect(history().map((c) => c.text)).toEqual(["keep me"]);
  removeFolder(id);
  expect(folders()).toEqual([]);
  expect(history()[0].folder).toBe(undefined);
  filter.set("all");
});

import { FAVORITES, moveFolder, renameFolder, tabList } from "./store";

test("the favorites tab and collections can be renamed and moved; the favorites cannot be deleted", () => {
  const a = addFolder("A")!;
  const b = addFolder("B")!;
  expect(tabList().map((f) => f.name)).toEqual(["收藏", "A", "B"]);
  expect(renameFolder(FAVORITES, "  星标 ")).toBe(true);
  expect(renameFolder(a, "星标")).toBe(false);
  expect(renameFolder(b, "")).toBe(false);
  expect(renameFolder(b, "工作")).toBe(true);
  moveFolder(FAVORITES, 1);
  moveFolder(b, -1);
  expect(tabList().map((f) => f.name)).toEqual(["A", "工作", "星标"]);
  moveFolder(FAVORITES, 1);
  expect(tabList().map((f) => f.name)).toEqual(["A", "工作", "星标"]);
  removeFolder(FAVORITES);
  removeFolder(a);
  removeFolder(b);
  expect(tabList()).toEqual([{ id: FAVORITES, name: "星标" }]);
  expect(folders()).toEqual([]);
  renameFolder(FAVORITES, "收藏");
});

import { isPrivate } from "./paste";

test("copies from password managers, or marked concealed, are private", () => {
  expect(isPrivate("com.1password.1password", false)).toBe(true);
  expect(isPrivate("com.apple.Passwords", false)).toBe(true);
  expect(isPrivate("com.bitwarden.desktop", false)).toBe(true);
  expect(isPrivate("dev.herdr.app", true)).toBe(true);
  expect(isPrivate("dev.herdr.app", false)).toBe(false);
  expect(isPrivate(undefined, false)).toBe(false);
});

import {
  addSnippet,
  matches,
  moveInFolder,
  plainText,
  prune,
  remove,
  saveSettings,
  setText,
  setTitle,
  settings,
  undoRemove,
} from "./store";

test("a search needs every word, in any order", () => {
  history.set([]);
  add("text", "上海项目的年度预算");
  add("text", "上海项目进度");
  const [budget, progress] = [history()[1], history()[0]];
  expect(matches(budget, "预算 上海")).toBe(true);
  expect(matches(progress, "预算 上海")).toBe(false);
  setTitle(progress.id, "周报开头");
  expect(matches(history().find((c) => c.id === progress.id)!, "周报")).toBe(true);
});

test("deleting can be undone, back in place", () => {
  history.set([]);
  add("text", "a");
  add("text", "b");
  add("text", "c");
  const ids = history().map((c) => c.id);
  remove([ids[0], ids[2]]);
  expect(history().map((c) => c.text)).toEqual(["b"]);
  expect(undoRemove()).toBe(2);
  expect(history().map((c) => c.text)).toEqual(["c", "b", "a"]);
  expect(undoRemove()).toBe(0);
});

test("titles, edited text and new snippets", () => {
  history.set([]);
  add("text", "hello");
  const id = history()[0].id;
  setTitle(id, "  问候  ");
  expect(history()[0].title).toBe("问候");
  setTitle(id, " ");
  expect(history()[0].title).toBe(undefined);
  setText(id, "https://example.com");
  expect(history()[0].kind).toBe("link");
  const folder = addFolder("模板")!;
  const sid = addSnippet("已收到，我会在［时间］前回复", folder)!;
  expect(history()[0].id).toBe(sid);
  expect(history()[0].folder).toBe(folder);
  removeFolder(folder);
});

test("a collection keeps the order the user gives it", () => {
  history.set([]);
  add("text", "one");
  add("text", "two");
  add("text", "three");
  const folder = addFolder("顺序")!;
  setFolder(history().map((c) => c.id), folder);
  filter.set(folder);
  const before = visible().map((c) => c.text);
  moveInFolder(visible()[0].id, 1);
  const after = visible().map((c) => c.text);
  expect(after).toEqual([before[1], before[0], before[2]]);
  filter.set("all");
  removeFolder(folder);
});

test("old clips go with a retention, favorites stay", () => {
  history.set([]);
  add("text", "old");
  add("text", "old favorite");
  add("text", "new");
  const long = Date.now() - 10 * 86_400_000;
  history.set(history().map((c) => (c.text.startsWith("old") ? { ...c, usedAt: long, pinned: c.text === "old favorite" } : c)));
  saveSettings({ retentionDays: 7 });
  prune();
  expect(history().map((c) => c.text).sort()).toEqual(["new", "old favorite"]);
  saveSettings({ retentionDays: 0 });
});

test("plain text drops trailing spaces and blank lines around", () => {
  expect(plainText("\n\n  第一行   \r\n第二行\t\n\n")).toBe("  第一行\n第二行");
  expect(settings().openState).toBe("resetOnNew");
});

test("favorites stay where they were copied, not at the top", () => {
  history.set([]);
  add("text", "older favorite");
  add("text", "newer");
  togglePin(history().find((c) => c.text === "older favorite")!.id);
  filter.set("all");
  expect(visible().map((c) => c.text)).toEqual(["newer", "older favorite"]);
});

import { PROVIDERS, STYLES, buildCommand, commandsOf, defaultPrompt, readLine, splitCommand, stripAnsi } from "./ai";

test("AI polishing reads the text out of the CLI's stream, and its errors", () => {
  const delta = (text: string) =>
    JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "text_delta", text } } });
  expect(readLine(delta("麻烦你"))).toEqual({ text: "麻烦你" });
  expect(readLine(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "…" } } }))).toEqual({});
  expect(readLine(JSON.stringify({ type: "result", is_error: true, result: "Not logged in" }))).toEqual({ error: "Not logged in" });
  expect(readLine(JSON.stringify({ type: "result", is_error: false, result: "ok" }))).toEqual({});
  expect(readLine("All skills up to date.")).toEqual({});
  expect(readLine("{broken")).toEqual({});
  expect(STYLES.map((s) => s.id)).toEqual(["polite", "concise", "casual", "english"]);
  expect(defaultPrompt(STYLES[3]).includes("英文")).toBe(true);
});

test("AI command lines: words, placeholders, and what goes to standard input", () => {
  expect(splitCommand(`claude -p --tools "" --x 'a b' c\\ d`)).toEqual(["claude", "-p", "--tools", "", "--x", "a b", "c d"]);
  const v = { system: "SYS", message: "原文 {model}", model: "" };
  // No model: the option goes with it; the text goes to stdin after the prompt.
  expect(buildCommand("codex exec -m {model} -", v)).toEqual({
    command: "codex",
    args: ["exec", "-"],
    stdin: "SYS\n\n<message>\n原文 {model}\n</message>",
  });
  // {system} given separately: only the message goes to stdin.
  expect(buildCommand("pi -p --model {model} --system-prompt {system}", { ...v, model: "gpt" })).toEqual({
    command: "pi",
    args: ["-p", "--model", "gpt", "--system-prompt", "SYS"],
    stdin: "<message>\n原文 {model}\n</message>",
  });
  // {prompt} as an argument: nothing on stdin, and a placeholder in the user's text stays as it is.
  const g = buildCommand("gemini -m {model} -p {prompt}", v);
  expect(g.args).toEqual(["-p", "SYS\n\n<message>\n原文 {model}\n</message>"]);
  expect(g.stdin).toBe("");
  expect(buildCommand("ollama run {model}", { ...v, model: "qwen3" }).args).toEqual(["run", "qwen3"]);
  expect(commandsOf(PROVIDERS.map((p) => p.template)).includes("cursor-agent")).toBe(true);
  expect(commandsOf(["/usr/local/bin/x --y", ""])).toEqual([]);
  expect(stripAnsi("\x1b[1;32m好的\x1b[0m")).toBe("好的");
  expect(new Set(PROVIDERS.map((p) => p.id)).size).toBe(PROVIDERS.length);
});

import { CACHE_MS, cacheKey, cachedPolish, pruneCache, rememberPolish } from "./ai";

test("rewrites are kept for a day, per text, style, tool, model and prompt", () => {
  const now = Date.now();
  const kept = pruneCache({ old: { text: "a", ms: 1, at: now - CACHE_MS - 1 }, fresh: { text: "b", ms: 2, at: now - 1000 } }, now);
  expect(Object.keys(kept)).toEqual(["fresh"]);
  const many = Object.fromEntries(Array.from({ length: 320 }, (_, i) => [`k${i}`, { text: "", ms: 0, at: now - i }]));
  const trimmed = pruneCache(many, now);
  expect(Object.keys(trimmed).length).toBe(300);
  expect("k0" in trimmed && !("k319" in trimmed)).toBe(true);

  expect(cachedPolish("缓存测试", 0)).toBe(undefined);
  rememberPolish("缓存测试", 0, "改好的", 2800);
  expect(cachedPolish("缓存测试", 0)?.text).toBe("改好的");
  expect(cachedPolish("缓存测试", 0)?.ms).toBe(2800);
  // Another style, model or prompt is another rewrite.
  expect(cachedPolish("缓存测试", 1)).toBe(undefined);
  expect(cacheKey("缓存测试", 0) === cacheKey("缓存测试", 1)).toBe(false);
  saveSettings({ aiModels: { claude: "sonnet" } });
  expect(cachedPolish("缓存测试", 0)).toBe(undefined);
  saveSettings({ aiModels: {}, aiPrompts: { polite: "只改错别字" } });
  expect(cachedPolish("缓存测试", 0)).toBe(undefined);
  saveSettings({ aiPrompts: {} });
  expect(cachedPolish("缓存测试", 0)?.text).toBe("改好的");
});

const SEEDED_FOLDERS = JSON.stringify([{ id: "pinned", name: "收藏" }, { id: "work", name: "work" }]);
/** 120 clips, newest first; the last two are in the collection "work", as kept clips end up. */
function seededHistory(): string {
  const now = Date.now();
  return JSON.stringify(
    Array.from({ length: 120 }, (_, i) => ({
      id: `c${i}`, kind: "text", text: `clip number ${i}`, createdAt: now - i * 1000, usedAt: now - i * 1000, pinned: false,
      ...(i >= 118 ? { folder: "work", order: i } : {}),
    })),
  );
}

test("going to a tab shows it from the top", async () => {
  const app = await open("./App.tsx", {
    storage: { "pastebox.history.v1": seededHistory(), "pastebox.folders.v1": SEEDED_FOLDERS },
  });
  await app.reopen();
  await app.waitFor("text:clip number 0");
  await app.keyboard.press("mod+down");
  await app.waitFor("text:clip number 117");
  await app.press("text:work");
  await app.waitFor("text:clip number 119");
  await app.press("text:全部");
  await app.waitFor("text:clip number 0");
});

test("a clip chosen from a collection is first in 全部 afterwards", async () => {
  const app = await open("./App.tsx", {
    storage: { "pastebox.history.v1": seededHistory(), "pastebox.folders.v1": SEEDED_FOLDERS },
  });
  await app.reopen();
  await app.press("text:work");
  await app.waitFor("text:clip number 119");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  if ((await app.clipboard()) !== "clip number 119") throw new Error("the chosen clip is not on the clipboard");
  await app.reopen();
  await app.press("text:全部");
  // The top of the list: the chosen clip, then what was first before.
  await app.waitFor("text:clip number 119");
  await app.waitFor("text:clip number 0");
});

test("with 粘贴后移到最前 off, a chosen clip stays where it was", async () => {
  const app = await open("./App.tsx", {
    storage: {
      "pastebox.history.v1": seededHistory(),
      "pastebox.folders.v1": SEEDED_FOLDERS,
      "pastebox.settings.v1": JSON.stringify({ moveUsedToTop: false }),
    },
  });
  await app.reopen();
  await app.press("text:work");
  await app.waitFor("text:clip number 119");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  if ((await app.clipboard()) !== "clip number 119") throw new Error("the chosen clip is not on the clipboard");
  await app.reopen();
  await app.press("text:全部");
  await app.waitFor("text:clip number 0");
  // Still last, after the clips it was copied before.
  await app.keyboard.press("mod+down");
  await app.waitFor("text:clip number 117");
  await app.waitFor("text:clip number 119");
});
