// Where the page's own tooltips go. They replace native title tooltips, which open a separate
// popup window; on GNOME Wayland the mouse cursor could vanish when the pointer went from such a
// tooltip back to the canvas.

import type { Size } from './types.ts';

/** Space between the button and its tooltip. */
const GAP = 6;
/** Closest a tooltip may come to the window edge. */
const MARGIN = 4;

/**
 * Top-left corner for a tooltip of `size` explaining `anchor` (a DOMRect-like box), centred below
 * it, or above when there is no room below, and kept inside `viewport`.
 */
export interface Anchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function placeTooltip(anchor: Anchor, size: Size, viewport: Size): { left: number; top: number } {
  const centre = (anchor.left + anchor.right) / 2;
  const left = Math.max(MARGIN, Math.min(centre - size.width / 2, viewport.width - size.width - MARGIN));
  let top = anchor.bottom + GAP;
  if (top + size.height > viewport.height - MARGIN) top = anchor.top - GAP - size.height;
  return { left: Math.round(left), top: Math.round(top) };
}
