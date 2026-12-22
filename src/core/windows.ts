// The floating windows (the colour palette, the 効果線 window, the Mermaid で編集 pane): where each sits, kept so that its bar can always
// be grabbed. Pure, no DOM (see editor/floating.ts).

export type WindowName = 'palette' | 'effects' | 'mermaid-pane';
export const WINDOW_NAMES: readonly WindowName[] = ['palette', 'effects', 'mermaid-pane'];
export interface WindowPos { x: number; y: number }
export type WindowPositions = Partial<Record<WindowName, WindowPos>>;

/** How much of a window's bar stays in sight, at least (px). */
export const KEEP_VISIBLE = 40;
/** The bar's height (px): the part that must stay below the top. */
export const BAR_HEIGHT = 28;

/**
 * Where a window of `size` at `pos` goes so that it stays in `area` (the page's free space): wholly inside when it
 * fits; else at least KEEP_VISIBLE px of its bar across and the whole bar's height down.
 */
export function clampWindow(pos: WindowPos, size: { width: number; height: number }, area: { x: number; y: number; width: number; height: number }): WindowPos {
  const fit = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const x = size.width <= area.width
    ? fit(pos.x, area.x, area.x + area.width - size.width)
    : fit(pos.x, area.x + KEEP_VISIBLE - size.width, area.x + area.width - KEEP_VISIBLE);
  const y = size.height <= area.height
    ? fit(pos.y, area.y, area.y + area.height - size.height)
    : fit(pos.y, area.y, area.y + area.height - BAR_HEIGHT);
  return { x: Math.round(x), y: Math.round(y) };
}

/** Saved window places: only finite numbers kept; a window without one sits where its style puts it. */
export function readWindowPositions(prefs: Readonly<Record<string, unknown>>): WindowPositions {
  const raw = prefs.windowPositions;
  const out: WindowPositions = {};
  if (!raw || typeof raw !== 'object') return out;
  const all: Readonly<Record<string, unknown>> = { ...raw };
  for (const name of WINDOW_NAMES) {
    const v = all[name];
    if (!v || typeof v !== 'object') continue;
    const p: Readonly<Record<string, unknown>> = { ...v };
    if (typeof p.x === 'number' && Number.isFinite(p.x) && typeof p.y === 'number' && Number.isFinite(p.y)) out[name] = { x: p.x, y: p.y };
  }
  return out;
}
