// View transform: screen = (scene + scroll) * zoom. Pure, no DOM.

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;
export const ZOOM_STEP = 0.1;

export function clampZoom(zoom) {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function toScene(view, sx, sy) {
  return [sx / view.zoom - view.scrollX, sy / view.zoom - view.scrollY];
}

export function toScreen(view, x, y) {
  return [(x + view.scrollX) * view.zoom, (y + view.scrollY) * view.zoom];
}

export function zoomAt(view, newZoom, sx, sy) {
  const zoom = clampZoom(newZoom);
  const [x, y] = toScene(view, sx, sy);
  return { ...view, zoom, scrollX: sx / zoom - x, scrollY: sy / zoom - y };
}

export function pan(view, dxScreen, dyScreen) {
  return { ...view, scrollX: view.scrollX + dxScreen / view.zoom, scrollY: view.scrollY + dyScreen / view.zoom };
}
