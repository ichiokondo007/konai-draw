// Where a new window of the app's is put: a little to the right of and below the window used last, the same
// size — so that both title bars can be seen and reached. Node only, no Electron.

export interface Bounds { x: number; y: number; width: number; height: number }
/** How far a new window is put from the one before, each way (px). */
export const WINDOW_STEP = 32;

/**
 * The bounds of a new window beside one at `prev`, on the screen whose usable part is `area`. A window that
 * would reach over the right or the bottom edge starts again at the left, or the top, of the screen (never a
 * window whose title bar cannot be reached).
 */
export function besideWindow(prev: Bounds, area: Bounds): Bounds {
  let x = prev.x + WINDOW_STEP, y = prev.y + WINDOW_STEP;
  if (x + prev.width > area.x + area.width) x = area.x;
  if (y + prev.height > area.y + area.height) y = area.y;
  return { x, y, width: prev.width, height: prev.height };
}
