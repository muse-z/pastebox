import type { Display } from "nsh/desktop";

type Point = { x: number; y: number };
type Size = { width: number; height: number };

/**
 * Where a window of `size` goes so it opens at the cursor: just below and right of it, on the
 * cursor's other side when there is no room, and kept inside the visible area of the display the
 * cursor is on (not under the menu bar or the Dock). Screen points, top-left origin.
 */
export function placeAtCursor(cursor: Point, size: Size, all: readonly Display[], gap = 8): Point {
  const inside = (d: Display) =>
    cursor.x >= d.bounds.origin.x &&
    cursor.x < d.bounds.origin.x + d.bounds.size.width &&
    cursor.y >= d.bounds.origin.y &&
    cursor.y < d.bounds.origin.y + d.bounds.size.height;
  const display = all.find(inside) ?? all.find((d) => d.primary) ?? all[0];
  let x = cursor.x + gap;
  let y = cursor.y + gap;
  if (display) {
    const v = display.visibleBounds;
    const right = v.origin.x + v.size.width;
    const bottom = v.origin.y + v.size.height;
    if (x + size.width > right) x = cursor.x - gap - size.width;
    if (y + size.height > bottom) y = cursor.y - gap - size.height;
    x = Math.max(v.origin.x, Math.min(x, right - size.width));
    y = Math.max(v.origin.y, Math.min(y, bottom - size.height));
  }
  return { x: Math.round(x), y: Math.round(y) };
}
