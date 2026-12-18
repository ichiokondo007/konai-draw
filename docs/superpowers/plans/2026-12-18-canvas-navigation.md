# Canvas navigation (fit to view, minimap) — Implementation Plan

**Goal:** One button (and Shift+1) shows the whole drawing; a small map at the bottom right shows where the view is and moves it by a click or by dragging its frame. Only the view changes: no element, selection, undo step or file format.

**Spec:** docs/superpowers/specs/2026-12-16-canvas-navigation-design.md (the owner's spec v0.1 is quoted there by chapter and id).

**Architecture:** All arithmetic in `src/core/navigation.ts` (pure, no DOM). The screen is `src/editor/navigator.ts`, which only calls it and sets `state.view` the way zooming does today (`updateUi`, `scheduleAutosave`, `requestDraw`). `Editor` gets `fitToScene()` and `drawNavigator()`; `draw()` calls the latter last.

## Global constraints

- One camera: `state.view` (`zoom`, `scrollX`, `scrollY`). No second one.
- No new dependency; no change to the drawing's data, the file format, undo / redo, the operations or MCP.
- Fit: insets top 84, bottom 64, left and right 48 px (each at most a quarter of the visible size); never above 100 %; never below `MIN_ZOOM` (10 %) — a drawing that still does not fit is centred at 10 % and a message says so; an empty drawing does nothing.
- The drawing's box is the one the PNG export uses (drawn shapes, fills, labels, arrowheads), moved to core and shared.
- Minimap: bottom right, 240 × 160 px, closed at first, open / closed kept in the user's preferences (`minimapOpen`), not in the file. While its frame is dragged the map's transform is fixed.
- `src/editor/navigator.ts` imports only `editor.ts` and core. Names, icons and wording are our own.

## Task 1: core/navigation.ts

**Files:** `src/core/navigation.ts` (new), `tests/navigation.test.ts` (new), `src/editor/files.ts` (uses `sceneBounds`).

```ts
export interface Insets { top: number; right: number; bottom: number; left: number }
export const FIT_INSETS: Insets;                       // 84, 48, 64, 48
export function sceneBounds(elements, measure): Box | null;
export function viewBox(view: View, size: Size): Box | null;
export function boxInView(box: Box, view: View, size: Size, insets?: Insets): boolean;
export function fitView(box: Box | null, size: Size, insets?: Insets): { view: View; fits: boolean } | null;
export interface MapTransform { x: number; y: number; scale: number; offsetX: number; offsetY: number }
export function mapTransform(box: Box, size: Size, padding?: number): MapTransform | null;
export function toMap(t, x, y): Point; export function fromMap(t, mx, my): Point;
export function mapBox(scene: Box | null, seen: Box): Box;      // union of the drawing and what is seen
export function centredView(view: View, size: Size, x: number, y: number): View;
export function draggedView(start: View, t: MapTransform, dx: number, dy: number): View;
export function frameOnMap(t, seen: Box, min?: number): Box;    // the view's frame in map px, at least `min` wide and high
export function mapShapes(elements): MapShape[];                // box | ellipse | diamond | line
export function readNavigatorPrefs(prefs): { minimapOpen: boolean };
```

- [ ] Failing tests: the spec's T-02 – T-07, T-09 – T-11, T-17, T-18 as arithmetic (positive and negative coordinates; tall and wide; a turned shape, an arrowhead, a label, a group's members; empty, a point, a flat line; a small drawing stays at 100 %; too big for 10 %; the owner's worked example with equal insets; round trips; NaN, Infinity, inverted, zero sizes).
- [ ] Implement; `files.ts` calls `sceneBounds`. `npm test`. Commit.

## Task 2: fit to view on the screen

**Files:** `src/editor/navigator.ts` (new), `src/editor/editor.ts`, `src/app.ts`, `src/index.html`, `src/style.css`, `src/editor/keyboard.ts`, `src/editor/panel.ts`, `src/editor/mermaidImport.ts`, `scripts/smoke/restore.cjs`.

- [ ] A button at the right end of `#footer` (own icon), tip 「全体を表示（Shift+1）」, disabled when the drawing is empty. Shift+1 (`e.code === 'Digit1'`), not while typing.
- [ ] `editor.fitToScene(onlyIfOutside?)`: the new view from `fitView`; the 10 % message; returns whether it moved.
- [ ] The Mermaid window calls `fitToScene(true)` after an import.
- [ ] Smoke: T-01, T-05, T-07, T-16, T-20, the import case. Commit.

## Task 3: the minimap

**Files:** `src/editor/navigator.ts`, `src/editor/editor.ts` (`draw()` calls `drawNavigator`, state `minimapOpen`, prefs), `src/konai-api.ts`, `src/app.ts`, `src/index.html`, `src/style.css`, `scripts/smoke/restore.cjs`.

- [ ] The island, its open and close buttons, the preference; drawn from `mapShapes` on a canvas of its own (the shapes on a second canvas redrawn only when the drawing or the transform changes; the frame over it each time). Nothing drawn while closed.
- [ ] Click outside the frame: `centredView`. Frame drag with pointer capture: `draggedView` from the transform and view at the press; the transform fixed until release; `pointercancel` / `lostpointercapture` end it the same way.
- [ ] Smoke: T-08 – T-15, T-19; a timing of 100 / 1,000 / 5,000 elements reported. Commit.

## Task 4: docs, samples, ledger

- [ ] README (the two features), docs/architecture.md (files, a section), the ledger (tasks, rulings, the T-01 – T-20 table, deferred minors).
- [ ] Samples in `.superpowers/canvas-navigation-shots/`.
- [ ] `npm test`, build, `mcp-check`, smoke, dist + check-package.
