import { run, spawn } from "process";
import type { ChildProcess } from "process";

/**
 * A long-lived JXA helper (one `osascript` run for the app's life) that answers one line per
 * command, so opening the panel and pasting do not each pay for starting a process:
 * - `info`: the cursor (screen points from the primary display's top left, the coordinates
 *   `displays()` and `setBounds` use) and the process id of the app in front;
 * - `return <pid> <0|1>`: brings that app's front window back (without its other windows),
 *   with the window that was focused at `info` raised again (several windows, several displays),
 *   waits until it is really in front, and with 1 posts ⌘V as a key event.
 * - `source <dir>`: the bundle id and name of the app in front (where a copy came from), writing
 *   its icon to `<dir>/<bundle id>.png` the first time, and 1 when the clipboard says its content
 *   is concealed (a password manager's).
 * Posting keys needs Accessibility permission (System Settings → Privacy & Security →
 * Accessibility); it answers `denied` without it. It exits when its stdin closes.
 */
const HELPER = `ObjC.import("AppKit"); ObjC.import("ApplicationServices");
ObjC.bindFunction("AXUIElementCreateApplication", ["id", ["int"]]);
ObjC.bindFunction("AXUIElementCopyAttributeValue", ["int", ["id", "id", "id*"]]);
ObjC.bindFunction("AXUIElementSetAttributeValue", ["int", ["id", "id", "id"]]);
ObjC.bindFunction("AXUIElementPerformAction", ["int", ["id", "id"]]);
function ax(el, k) { var r = Ref(); try { return $.AXUIElementCopyAttributeValue(el, $(k), r) === 0 ? r[0] : null; } catch (e) { return null; } }
function focusedWindow(pid) { return pid > 0 ? ax($.AXUIElementCreateApplication(pid), "AXFocusedWindow") : null; }
function sameWindow(a, b) { try { return !!a && !!b && a.isEqual(b); } catch (e) { return false; } }
function raise(win) {
  try {
    $.AXUIElementSetAttributeValue(win, $("AXMain"), $.NSNumber.numberWithBool(true));
    $.AXUIElementPerformAction(win, $("AXRaise"));
  } catch (e) {}
}
// The window the user was typing in when the panel opened: with several windows (on several displays),
// bringing the app back alone may bring another of its windows, and the paste would land there.
var saved = { pid: 0, win: null };
var inH = $.NSFileHandle.fileHandleWithStandardInput;
var outH = $.NSFileHandle.fileHandleWithStandardOutput;
function reply(s) { outH.writeData($(s + "\\n").dataUsingEncoding($.NSUTF8StringEncoding)); }
function spin(sec) { $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(sec)); }
// Whether the app is in front now, asked of the app itself: front() is only as fresh as this process's
// run loop, and still names the app the panel was opened over while PasteBox has the keyboard.
function isFront(pid) {
  if (!$.AXIsProcessTrusted()) return front() === pid;
  try { var v = ax($.AXUIElementCreateApplication(pid), "AXFrontmost"); return !!v && !!v.boolValue; } catch (e) { return front() === pid; }
}
function front() { var a = $.NSWorkspace.sharedWorkspace.frontmostApplication; return a.isNil() ? 0 : a.processIdentifier; }
// The apps that own ordinary windows on screen, from the topmost window down, each once.
function windowOwners() {
  var out = [];
  try {
    var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0)));
    for (var i = 0; i < list.length; i++) {
      if (list[i].kCGWindowLayer === 0 && out.indexOf(list[i].kCGWindowOwnerPID) < 0) out.push(list[i].kCGWindowOwnerPID);
    }
  } catch (e) {}
  return out;
}
function topApp() {
  try {
    var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0)));
    for (var i = 0; i < list.length; i++) {
      if (list[i].kCGWindowLayer !== 0) continue;
      var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(list[i].kCGWindowOwnerPID);
      return app.isNil() ? null : app;
    }
  } catch (e) {}
  return null;
}
function handle(line) {
  var p = line.split(" ");
  if (p[0] === "info") {
    var m = $.NSEvent.mouseLocation, h = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
    // This process waits on its input, not on its run loop, and AppKit learns which app is in front
    // through the run loop: unasked, it still names the app of the last command (the last paste).
    var was = front(), t0 = Date.now(), how = "workspace";
    spin(0.02);
    var a = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    // Even then it may be the old answer, so each app is asked whether it is in front: first the one
    // AppKit names, then the owners of the windows from the top down. (The topmost window alone does
    // not tell: with an app full screen on another display, its windows stay above the active app's.)
    var asked = [], found = null;
    if ($.AXIsProcessTrusted()) {
      var pids = a.isNil() ? [] : [a.processIdentifier];
      windowOwners().forEach(function (o) { if (pids.indexOf(o) < 0) pids.push(o); });
      for (var k = 0; k < pids.length && k < 8 && !found; k++) {
        asked.push(pids[k]);
        if (isFront(pids[k])) found = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pids[k]);
      }
    }
    if (found && !found.isNil()) { a = found; how = "asked " + asked.length; }
    else {
      // Nobody answered: believe the owner of the topmost window over an answer that did not change.
      var top = topApp();
      if (top && !a.isNil() && a.processIdentifier === was && top.processIdentifier !== was) { a = top; how = "top window"; }
    }
    how += " " + (Date.now() - t0) + "ms";
    // PasteBox itself (its panel already open) is never the app to go back to.
    var bid = a.isNil() || a.bundleIdentifier.isNil() ? "" : a.bundleIdentifier.js;
    var pid = a.isNil() || bid === "dev.local.pastebox" ? 0 : a.processIdentifier;
    if (pid > 0) saved = { pid: pid, win: $.AXIsProcessTrusted() ? focusedWindow(pid) : null };
    return m.x + "," + (h - m.y) + "," + pid + "," + (bid || "?") + "," + how;
  }
  if (p[0] === "return") {
    var pid = Number(p[1]), paste = p[2] === "1", t0 = Date.now();
    var win = saved.pid === pid ? saved.win : null, raised = "";
    if (pid > 0) {
      if (win) raise(win);
      var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
      if (!app.isNil()) app.activateWithOptions(2);
      for (var i = 0; i < 60 && !isFront(pid); i++) spin(0.005);
      spin(0.005);
      // The app is in front: make sure its window in front is the one the user left, before ⌘V.
      if (win) {
        for (var j = 0; j < 40 && !sameWindow(focusedWindow(pid), win); j++) {
          if (j % 10 === 0) raise(win);
          spin(0.005);
        }
        raised = sameWindow(focusedWindow(pid), win) ? " window ok" : " window lost";
      }
    }
    var waited = Date.now() - t0 + " front " + front() + raised;
    if (!paste) return "returned " + waited;
    if (!$.AXIsProcessTrusted()) return "denied " + waited;
    var src = $.CGEventSourceCreate($.kCGEventSourceStateHIDSystemState);
    [true, false].forEach(function (down) {
      var e = $.CGEventCreateKeyboardEvent(src, 9, down);
      $.CGEventSetFlags(e, $.kCGEventFlagMaskCommand);
      $.CGEventPost($.kCGHIDEventTap, e);
    });
    return "pasted " + waited;
  }
  if (p[0] === "source") {
    // The app in front, as the source of what was just copied; its icon is written once as <dir>/<bundle id>.png.
    spin(0.01);
    var a = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    if (a.isNil() || a.bundleIdentifier.isNil()) return "";
    var bid = a.bundleIdentifier.js.replace(/[^A-Za-z0-9._-]/g, "_");
    if (bid === "dev.local.pastebox") return "";
    var name = a.localizedName.isNil() ? bid : a.localizedName.js;
    var dir = line.slice(7), path = dir + "/" + bid + ".png";
    var fm = $.NSFileManager.defaultManager;
    if (!fm.fileExistsAtPath(path) && !a.icon.isNil()) {
      fm.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(dir, true, $(), null);
      var rect = $.NSMakeRect(0, 0, 64, 64);
      var out = $.NSImage.alloc.initWithSize($.NSMakeSize(64, 64));
      out.lockFocus;
      a.icon.drawInRectFromRectOperationFraction(rect, $.NSZeroRect, $.NSCompositingOperationSourceOver, 1.0);
      var rep = $.NSBitmapImageRep.alloc.initWithFocusedViewRect(rect);
      out.unlockFocus;
      rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(path, true);
    }
    // Password managers mark what they copy as concealed (nspasteboard.org): it is not to be kept.
    var types = ObjC.deepUnwrap($.NSPasteboard.generalPasteboard.types) || [];
    var concealed = types.some(function (t) { return t === "org.nspasteboard.ConcealedType" || t === "org.nspasteboard.TransientType" || t === "com.agilebits.onepassword"; });
    return bid + "|" + name.replace(/[|\\r\\n]/g, " ") + "|" + (concealed ? 1 : 0);
  }
  return "error unknown";
}
function run() {
  var buf = "";
  for (;;) {
    var d = inH.availableData;
    if (Number(d.length) < 1) return "";
    buf += $.NSString.alloc.initWithDataEncoding(d, $.NSUTF8StringEncoding).js;
    var n;
    while ((n = buf.indexOf("\\n")) >= 0) { var line = buf.slice(0, n); buf = buf.slice(n + 1); reply(handle(line)); }
  }
}
`;

let helper: ChildProcess | null = null;
const waiting: ((line: string) => void)[] = [];

function startHelper(): ChildProcess {
  const child = spawn("/usr/bin/osascript", ["-l", "JavaScript", "-e", HELPER], { stdin: "pipe", lines: true });
  child.on("stdout", (line) => waiting.shift()?.(line));
  child.on("stderr", (text) => console.warn("PasteBox helper:", text));
  child.on("exit", () => {
    if (helper === child) helper = null;
    // Whatever was waiting will hear nothing more.
    waiting.splice(0).forEach((resolve) => resolve(""));
  });
  return child;
}

/** Sends one command to the helper (started on first use) and resolves with its answer ("" on failure). */
function ask(command: string, timeoutMs = 2000): Promise<string> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (line: string) => {
      if (done) return;
      done = true;
      resolve(line);
    };
    try {
      helper ??= startHelper();
      waiting.push(finish);
      helper.write(command + "\n");
    } catch (e) {
      console.warn("PasteBox: helper failed", e);
      helper?.kill();
      helper = null;
      finish("");
      return;
    }
    setTimeout(() => {
      if (done) return;
      // A helper that stopped answering is replaced; its queue is dropped with it.
      console.warn("PasteBox: helper timed out on", command);
      const stale = helper;
      helper = null;
      stale?.kill();
      waiting.splice(0);
      finish("");
    }, timeoutMs);
  });
}

/** Where a clip was copied from: the app in front at the time. */
export interface ClipSource {
  /** The app's bundle identifier; its icon is `<icons dir>/<id>.png`. */
  id: string;
  name: string;
}

/** Apps whose copies are never kept: password managers, even when they do not mark them concealed. */
const PRIVATE_APPS = [
  /^com\.1password\./,
  /^com\.agilebits\./,
  /^com\.lastpass\./,
  /^com\.dashlane\./,
  /^com\.bitwarden\./,
  /^in\.sinew\.Enpass/,
  /^com\.apple\.keychainaccess$/,
  /^com\.apple\.Passwords$/,
];

/** Whether a copy from this app, or with these clipboard marks, must not be recorded. */
export function isPrivate(appId: string | undefined, concealed: boolean): boolean {
  return concealed || (appId !== undefined && PRIVATE_APPS.some((re) => re.test(appId)));
}

/**
 * The app in front now, with its icon saved under `iconsDir`, and whether what was copied
 * is private (concealed, or from a password manager); `source` is `undefined` when there is none to name.
 */
export async function frontSource(iconsDir: string): Promise<{ source?: ClipSource; private: boolean }> {
  const [id, name, concealed] = (await ask(`source ${iconsDir}`)).split("|");
  return { source: id && name ? { id, name } : undefined, private: isPrivate(id || undefined, concealed === "1") };
}

/** Starts the helper ahead of the first hotkey, so even the first open is quick. */
export function warmUp(): void {
  void ask("info");
}

/**
 * Brings back the app that was in front (by process id) and, with `paste`, sends it ⌘V.
 * `"denied"` when Accessibility permission is missing.
 */
export async function returnToApp(pid: number | null, paste: boolean): Promise<"pasted" | "returned" | "denied" | "failed"> {
  const reply = await ask(`return ${pid ?? 0} ${paste ? 1 : 0}`);
  console.info(`PasteBox: back to ${pid ?? "none"}: ${reply}`);
  const answer = reply.split(" ")[0];
  if (answer === "pasted" || answer === "returned") return answer;
  if (answer === "denied") {
    console.warn("PasteBox: auto paste needs Accessibility permission");
    return "denied";
  }
  console.warn("PasteBox: returning to the app failed:", answer);
  return "failed";
}

/**
 * The mouse cursor's position in screen points, from the primary display's top left corner.
 * nsh has no API for it, so the helper asks AppKit; it needs no permission. `null` when it cannot tell.
 */
export async function cursorPosition(): Promise<{ x: number; y: number } | null> {
  return (await cursorAndFrontApp()).cursor;
}

/**
 * The cursor (as `cursorPosition`) and the process id of the app in front, read together
 * when the panel opens: the panel takes the focus, so choosing a clip hands it back to that app.
 */
export async function cursorAndFrontApp(): Promise<{ cursor: { x: number; y: number } | null; frontApp: number | null }> {
  const [xs, ys, pids, bid, how] = (await ask("info")).split(",");
  console.info(`PasteBox: in front: ${pids} ${bid} (${how})`);
  const x = Number(xs);
  const y = Number(ys);
  const pid = Number(pids);
  return {
    cursor: xs && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null,
    frontApp: pid > 0 ? pid : null,
  };
}

/** Opens the Accessibility pane of System Settings. */
export async function openAccessibilitySettings(): Promise<void> {
  await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"]).catch(() => {});
}

/** Shows files in Finder, selected. */
export async function revealInFinder(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await run("/usr/bin/open", ["-R", ...paths]).catch((e) => console.warn("PasteBox: could not show in Finder", e));
}

/** Copies the clip, then pastes it into the app in front now (a global shortcut, the panel closed). */
export async function pasteIntoFrontApp(): Promise<"pasted" | "returned" | "denied" | "failed"> {
  const { frontApp } = await cursorAndFrontApp();
  return returnToApp(frontApp, true);
}
