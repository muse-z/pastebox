import { run } from "process";

/**
 * Brings back the app that was in front (by process id) and, with `paste`, sends it ⌘V: one
 * `osascript` run, so the switch and the paste follow each other without a gap. Only that app's
 * front window comes forward (no reshuffling of its other windows), and ⌘V goes out as a system
 * key event rather than through System Events. Sending keys needs Accessibility permission
 * (System Settings → Privacy & Security → Accessibility); `"denied"` when it is missing.
 */
export async function returnToApp(pid: number | null, paste: boolean): Promise<"pasted" | "returned" | "denied" | "failed"> {
  const script = `
ObjC.import("AppKit"); ObjC.import("ApplicationServices");
function run(argv) {
  var pid = Number(argv[0]), paste = argv[1] === "1";
  if (pid > 0) {
    var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
    // 2: NSApplicationActivateIgnoringOtherApps, without bringing all its windows forward.
    if (app && !app.isNil()) app.activateWithOptions(2);
  }
  if (!paste) return "returned";
  if (!$.AXIsProcessTrusted()) return "denied";
  // Let the activation land before the keys go out.
  if (pid > 0) delay(0.06);
  var src = $.CGEventSourceCreate($.kCGEventSourceStateHIDSystemState);
  [true, false].forEach(function (down) {
    var e = $.CGEventCreateKeyboardEvent(src, 9, down); // 9: the V key
    $.CGEventSetFlags(e, $.kCGEventFlagMaskCommand);
    $.CGEventPost($.kCGHIDEventTap, e);
  });
  return "pasted";
}`;
  try {
    const out = await run("/usr/bin/osascript", ["-l", "JavaScript", "-e", script, String(pid ?? 0), paste ? "1" : "0"], {
      timeoutMs: 5000,
    });
    const result = out.stdout.trim();
    if (out.code !== 0 || !["pasted", "returned", "denied"].includes(result)) {
      console.warn("PasteBox: returning to the app failed:", out.stderr.trim());
      return "failed";
    }
    if (result === "denied") console.warn("PasteBox: auto paste needs Accessibility permission");
    return result as "pasted" | "returned" | "denied";
  } catch (e) {
    console.warn("PasteBox: returning to the app failed", e);
    return "failed";
  }
}

/**
 * The mouse cursor's position in screen points, from the primary display's top left corner
 * (the coordinates nsh's `displays()` and `setBounds` use). nsh has no API for it, so this asks
 * AppKit through JXA; it needs no permission. `null` when it cannot tell.
 */
export async function cursorPosition(): Promise<{ x: number; y: number } | null> {
  return (await cursorAndFrontApp()).cursor;
}

/**
 * The cursor (as `cursorPosition`) and the process id of the app in front, read in one call
 * when the panel opens: the panel takes the focus, so choosing a clip hands it back to that app.
 */
export async function cursorAndFrontApp(): Promise<{ cursor: { x: number; y: number } | null; frontApp: number | null }> {
  try {
    const out = await run(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        // AppKit's origin is the primary screen's bottom left: flip y against its height.
        'ObjC.import("AppKit"); var p = $.NSEvent.mouseLocation; var h = $.NSScreen.screens.objectAtIndex(0).frame.size.height; var a = $.NSWorkspace.sharedWorkspace.frontmostApplication; p.x + "," + (h - p.y) + "," + (a && a.bundleIdentifier.js !== "dev.local.pastebox" ? a.processIdentifier : 0)',
      ],
      { timeoutMs: 2000 },
    );
    const [xs, ys, app] = out.stdout.trim().split(",");
    const x = Number(xs);
    const y = Number(ys);
    return {
      cursor: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null,
      frontApp: Number(app) > 0 ? Number(app) : null,
    };
  } catch (e) {
    console.warn("PasteBox: could not read the cursor position", e);
    return { cursor: null, frontApp: null };
  }
}

/** Opens the Accessibility pane of System Settings. */
export async function openAccessibilitySettings(): Promise<void> {
  await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"]).catch(() => {});
}
