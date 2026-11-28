// Canvas cursors for each tool.
//
// The drawing tools draw their own cross instead of asking for the system 'crosshair' cursor:
// on GNOME Wayland that cursor could leave the pointer invisible over the canvas, while an image
// cursor is drawn by the app itself and does not depend on the desktop's cursor theme.

const CROSS_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
  '<path d="M12 3v18M3 12h18" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' +
  '<path d="M12 4v16M4 12h16" stroke="#23272b" stroke-width="1.5"/>' +
  '</svg>';

/** The page-drawn cross, hotspot in its middle, with the system one as a fallback. */
export const CROSSHAIR = `url("data:image/svg+xml,${encodeURIComponent(CROSS_SVG)}") 12 12, crosshair`;

/** CSS cursor for the canvas while `tool` is active. */
export function toolCursor(tool) {
  if (tool === 'selection') return 'default';
  if (tool === 'text') return 'text';
  return CROSSHAIR;
}
