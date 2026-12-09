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

import { add, addFolder, filter, folders, history, removeFolder, setFolder, visible, clearUnpinned } from "./store";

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

import { isPrivate } from "./paste";

test("copies from password managers, or marked concealed, are private", () => {
  expect(isPrivate("com.1password.1password", false)).toBe(true);
  expect(isPrivate("com.apple.Passwords", false)).toBe(true);
  expect(isPrivate("com.bitwarden.desktop", false)).toBe(true);
  expect(isPrivate("dev.herdr.app", true)).toBe(true);
  expect(isPrivate("dev.herdr.app", false)).toBe(false);
  expect(isPrivate(undefined, false)).toBe(false);
});
