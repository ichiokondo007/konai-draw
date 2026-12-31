// View transform: screen = (scene + scroll) * zoom. Pure, no DOM.
import type { Point, View } from './types.ts';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;
export const ZOOM_STEP = 0.1;

export function clampZoom(zoom: number, least = MIN_ZOOM): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(least, zoom));
}

export function toScene(view: View, sx: number, sy: number): Point {
  return [sx / view.zoom - view.scrollX, sy / view.zoom - view.scrollY];
}

export function toScreen(view: View, x: number, y: number): Point {
  return [(x + view.scrollX) * view.zoom, (y + view.scrollY) * view.zoom];
}

export function zoomAt<T extends View>(view: T, newZoom: number, sx: number, sy: number, least = MIN_ZOOM): T {
  const zoom = clampZoom(newZoom, least);
  const [x, y] = toScene(view, sx, sy);
  return { ...view, zoom, scrollX: sx / zoom - x, scrollY: sy / zoom - y };
}

export function pan<T extends View>(view: T, dxScreen: number, dyScreen: number): T {
  return { ...view, scrollX: view.scrollX + dxScreen / view.zoom, scrollY: view.scrollY + dyScreen / view.zoom };
}
