import { run, spawn } from "process";
import type { ChildProcess } from "process";

/**
 * A long-lived JXA helper (one `osascript` run for the app's life) that answers one line per
 * command, so opening the panel and pasting do not each pay for starting a process:
 * - `info`: the cursor (screen points from the primary display's top left, the coordinates
 *   `displays()` and `setBounds` use) and the process id of the app in front;
 * - `return <pid> <0|1>`: brings that app's front window back (without its other windows),
 *   waits until it is really in front, and with 1 posts ⌘V as a key event.
 * - `source <dir>`: the bundle id and name of the app in front (where a copy came from), writing
 *   its icon to `<dir>/<bundle id>.png` the first time, and 1 when the clipboard says its content
 *   is concealed (a password manager's).
 * Posting keys needs Accessibility permission (System Settings → Privacy & Security →
 * Accessibility); it answers `denied` without it. It exits when its stdin closes.
 */
const HELPER = `ObjC.import("AppKit"); ObjC.import("ApplicationServices");
var inH = $.NSFileHandle.fileHandleWithStandardInput;
var outH = $.NSFileHandle.fileHandleWithStandardOutput;
function reply(s) { outH.writeData($(s + "\\n").dataUsingEncoding($.NSUTF8StringEncoding)); }
function spin(sec) { $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(sec)); }
function front() { var a = $.NSWorkspace.sharedWorkspace.frontmostApplication; return a.isNil() ? 0 : a.processIdentifier; }
function handle(line) {
  var p = line.split(" ");
  if (p[0] === "info") {
    var m = $.NSEvent.mouseLocation, h = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
    var a = $.NSWorkspace.sharedWorkspace.frontmostApplication;
    // PasteBox itself (its panel already open) is never the app to go back to.
    var pid = a.isNil() || a.bundleIdentifier.js === "dev.local.pastebox" ? 0 : a.processIdentifier;
    return m.x + "," + (h - m.y) + "," + pid;
  }
  if (p[0] === "return") {
    var pid = Number(p[1]), paste = p[2] === "1", t0 = Date.now();
    if (pid > 0) {
      var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
      if (!app.isNil()) app.activateWithOptions(2);
      for (var i = 0; i < 60 && front() !== pid; i++) spin(0.005);
    }
    var waited = Date.now() - t0;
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
  const answer = (await ask(`return ${pid ?? 0} ${paste ? 1 : 0}`)).split(" ")[0];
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
  const [xs, ys, pids] = (await ask("info")).split(",");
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
