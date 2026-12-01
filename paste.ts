import { run } from "process";

/**
 * Sends ⌘V to the frontmost app through System Events.
 * macOS asks once for Accessibility permission (System Settings → Privacy & Security → Accessibility).
 */
export async function pasteToFrontApp(): Promise<boolean> {
  try {
    const out = await run(
      "/usr/bin/osascript",
      ["-e", 'tell application "System Events" to keystroke "v" using command down'],
      { timeoutMs: 5000 },
    );
    if (out.code !== 0) {
      console.warn("PasteBox: auto paste failed:", out.stderr.trim());
      return false;
    }
    return true;
  } catch (e) {
    console.warn("PasteBox: auto paste failed", e);
    return false;
  }
}

/**
 * The mouse cursor's position in screen points, from the primary display's top left corner
 * (the coordinates nsh's `displays()` and `setBounds` use). nsh has no API for it, so this asks
 * AppKit through JXA; it needs no permission. `null` when it cannot tell.
 */
export async function cursorPosition(): Promise<{ x: number; y: number } | null> {
  try {
    const out = await run(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        // AppKit's origin is the primary screen's bottom left: flip y against its height.
        'ObjC.import("AppKit"); var p = $.NSEvent.mouseLocation; var h = $.NSScreen.screens.objectAtIndex(0).frame.size.height; p.x + "," + (h - p.y)',
      ],
      { timeoutMs: 2000 },
    );
    const [x, y] = out.stdout.trim().split(",").map(Number);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  } catch (e) {
    console.warn("PasteBox: could not read the cursor position", e);
    return null;
  }
}

/** Opens the Accessibility pane of System Settings. */
export async function openAccessibilitySettings(): Promise<void> {
  await run("/usr/bin/open", ["x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"]).catch(() => {});
}
