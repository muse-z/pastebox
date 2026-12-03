import { run } from "process";

/**
 * Sends ⌘V to the frontmost app through System Events.
 * macOS asks once for Accessibility permission (System Settings → Privacy & Security → Accessibility).
 */
export async function pasteToFrontApp(): Promise<"pasted" | "denied" | "failed"> {
  try {
    const out = await run(
      "/usr/bin/osascript",
      ["-e", 'tell application "System Events" to keystroke "v" using command down'],
      { timeoutMs: 5000 },
    );
    if (out.code !== 0) {
      console.warn("PasteBox: auto paste failed:", out.stderr.trim());
      // 1002: no Accessibility permission to send keystrokes.
      return /\(1002\)|not allowed|不允许/.test(out.stderr) ? "denied" : "failed";
    }
    return "pasted";
  } catch (e) {
    console.warn("PasteBox: auto paste failed", e);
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
 * The cursor (as `cursorPosition`) and the bundle id of the app in front, read in one call
 * when the panel opens: the panel takes the focus, so choosing a clip hands it back to that app.
 */
export async function cursorAndFrontApp(): Promise<{ cursor: { x: number; y: number } | null; frontApp: string | null }> {
  try {
    const out = await run(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        // AppKit's origin is the primary screen's bottom left: flip y against its height.
        'ObjC.import("AppKit"); var p = $.NSEvent.mouseLocation; var h = $.NSScreen.screens.objectAtIndex(0).frame.size.height; var a = $.NSWorkspace.sharedWorkspace.frontmostApplication; p.x + "," + (h - p.y) + "," + (a ? a.bundleIdentifier.js : "")',
      ],
      { timeoutMs: 2000 },
    );
    const [xs, ys, app] = out.stdout.trim().split(",");
    const x = Number(xs);
    const y = Number(ys);
    return {
      cursor: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null,
      frontApp: app && app !== "dev.local.pastebox" ? app : null,
    };
  } catch (e) {
    console.warn("PasteBox: could not read the cursor position", e);
    return { cursor: null, frontApp: null };
  }
}

/** Brings the app with this bundle id back to the front. */
export async function activateApp(bundleId: string): Promise<void> {
  await run("/usr/bin/open", ["-b", bundleId], { timeoutMs: 3000 }).catch((e) => {
    console.warn("PasteBox: could not bring back", bundleId, e);
  });
}

/** Opens the Accessibility pane of System Settings. */
export async function openAccessibilitySettings(): Promise<void> {
  await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"]).catch(() => {});
}
