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
export function toolCursor(tool: string): string {
  if (tool === 'selection') return 'default';
  if (tool === 'text') return 'text';
  if (tool === 'hand') return 'grab';
  return CROSSHAIR;
}

// A three-quarter circle with an arrowhead, drawn by the page like the cross.
const ROTATE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">' +
  '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M18.5 12a6.5 6.5 0 1 1-2-4.7M17 3.5v4h-4" stroke="#fff" stroke-width="4.5"/>' +
  '<path d="M18.5 12a6.5 6.5 0 1 1-2-4.7M17 3.5v4h-4" stroke="#23272b" stroke-width="1.6"/>' +
  '</g></svg>';

/** Cursor over the rotation handle, hotspot in its middle; 'grab' where image cursors fail. */
export const ROTATE = `url("data:image/svg+xml,${encodeURIComponent(ROTATE_SVG)}") 12 12, grab`;
