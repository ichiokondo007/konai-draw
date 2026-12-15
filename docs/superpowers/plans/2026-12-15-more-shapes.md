# More Shapes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eight more box shapes (cylinder, cloud, person, document, hexagon, parallelogram, trapezoid, pill) that an LLM names in `diagram` / `create` / `update`, drawn hand-made, with lines reaching their outlines and labels inside; and one small row in the style panel to change a box's shape.

**Architecture:** A shape is a rectangle element with an optional `shape` field (file version stays 2; an older app shows a rectangle). One pure module `src/core/shapes.ts` holds everything about the shapes: the catalogue (names, Japanese label, meaning), and for a shape and a box its drawing parts (SVG path data), outline polygon and text box. Drawing, hit-testing, connectors and labels ask it; the style panel's row and the MCP instructions are generated from its catalogue.

**Tech Stack:** TypeScript (Node ≥ 22.18), rough.js paths, `node --test`, Electron smoke tests.

**Spec:** `docs/superpowers/specs/2026-12-15-more-shapes-design.md`.

## Global Constraints

- The purpose: an LLM makes diagrams that say more by shape. No polish for people beyond the one panel row.
- Stored as `type: 'rectangle'` + `shape` (one of the eight); anything else read from a file is dropped (a plain rectangle). Ellipse and diamond stay their own types. Existing drawings do not change by a pixel or a byte.
- To an agent the shape's name is the kind: `create element.type`, `diagram nodes[].shape`, `update set.shape`, and `describe`'s `type` all use the eleven names (`rectangle`, `ellipse`, `diamond` + the eight).
- A shaped rectangle is never a frame (`contains`, layout frames, diagram groups) and never carries a diagram icon.
- Everything about a shape comes from `core/shapes.ts`; no shape names or icons in `index.html`.
- Sizes when left out: cylinder 140×100, cloud 180×110, person 100×130, document 150×100, hexagon 170×80, parallelogram 170×80, trapezoid 170×80, pill 160×64 — grown until the centre label fits the shape's text box.
- No names, icons, wording or fonts from existing products. Commit trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Branch `feat/more-shapes`; no push, no merge.

## Review Focus

1. A line to each shape from every direction, and to a turned shape — its end lies on the outline (4 px off), never inside it or far from it. (Task 2)
2. A label too long for its shape — wraps inside the text box; when it cannot fit, the "label too big" warning says so. (Tasks 2, 3)
3. A file with `shape: 'star'`, or `shape` on an ellipse — read as a plain element, saved as read; an old file unchanged. (Task 1)
4. `update set.shape` from any of the eleven to any other — id, place, size, labels, style, key and lines kept; the same shape again changes nothing. (Task 3)
5. A shaped rectangle named in a diagram group, or holding other boxes when a layout reads frames from places — refused / not taken for a frame. (Task 3)

---

### Task 1: `core/shapes.ts` and the field

**Files:** Create `src/core/shapes.ts`, `tests/shapes.test.ts`; modify `src/core/types.ts` (`ShapeElement.shape?: BoxShape`), `src/core/scene.ts`, `tests/scene.test.ts`, `tests/fixtures/makeAllElements.ts` (+ regenerate the sample).

**Interfaces (produced):**

```ts
export type BoxShape = 'cylinder' | 'cloud' | 'person' | 'document' | 'hexagon' | 'parallelogram' | 'trapezoid' | 'pill';   // in types.ts
export type ShapeName = 'rectangle' | 'ellipse' | 'diamond' | BoxShape;
export const BOX_SHAPES: readonly BoxShape[]; export const SHAPE_NAMES: readonly ShapeName[];
export const isBoxShape: (v: unknown) => v is BoxShape; export const isShapeName: (v: unknown) => v is ShapeName;
/** One entry per shape, in the order shown: its name, what a person reads (Japanese), what it means in a diagram (English, for agents), its size when none is given. */
export const SHAPE_CATALOG: readonly { name: ShapeName; label: string; meaning: string; size: readonly [number, number] }[];
/** The shape an element is, as an agent names it; null for what is no box shape. */
export function shapeOf(el: DrawElement): ShapeName | null;
/** What to draw for a shape in a box: SVG path data in scene coordinates; `fill` false for a stroke that closes nothing. */
export function shapeParts(shape: ShapeName, box: Box): { d: string; fill: boolean }[];
/** The polygon lines connect to and clicks are tested against (scene coordinates, the box's centre inside it). */
export function shapeOutline(shape: BoxShape, box: Box): Point[];
/** Where the centre label goes. */
export function shapeTextBox(shape: BoxShape, box: Box): Box;
/** The shapes and their meanings as one text for agents. */
export const SHAPE_HELP: string;
```

- [ ] **Step 1: Failing tests** — `tests/shapes.test.ts`: the catalogue has the eleven names once each, each with a label and a meaning; for each of the eight and boxes 160×80, 60×200, 400×40: every outline point is inside the box, the centre is inside the outline (`insidePolygon`), the text box is inside the box and has positive size, every number in every part's path data is inside the box (±0.5); `shapeOf`. `tests/scene.test.ts`: `shape` kept on a rectangle when one of the eight, dropped when unknown or on an ellipse; written back as read; an old file has none.
- [ ] **Step 2:** FAIL. **Step 3: Implement** (the sample's `rotated` rectangle gets `shape: 'hexagon'`; fixture commit apart). **Step 4:** `npm test` PASS. **Step 5: Commit**.

### Task 2: Drawing, lines, clicks, labels

**Files:** Modify `src/render.ts`, `src/render/overlay.ts`, `src/render/text.ts`, `src/editor/text.ts`, `src/core/hit.ts`, `src/core/bindings.ts`, `src/core/labels.ts`; tests `tests/bindings.test.ts`, `tests/hit.test.ts`, `tests/labels.test.ts`.

- `labels.ts`: `export function labelArea(el, pos): Box` — a shaped rectangle's centre label goes in `shapeTextBox`, every other label in the element's box as before; the three callers of `shapeLabelLayout` use it. `export function labelsFit(el, measure): boolean` (what the warning asks).
- `bindings.ts`: for a shaped rectangle, `gauge` is by the ray from the centre to the outline; near/inside distances by the outline polygon; `sidePoint` puts an end on the outline at its place along the side.
- `hit.ts`: inside the outline when filled, else near it.
- `render.ts`: `rectangle` with a shape draws `shapeParts` as rough paths (parts with `fill: false` get no background).
- [ ] **Step 1: Failing tests:** for each shape, an arrow from each of 8 directions: `edgePoint` lies outside the outline polygon and within 4.5 px of it; `sidePoint` for the four sides at 0.25 / 0.5 / 0.75 lies within 4.5 px of the outline and on that side; a shape turned by 30°. Hit: a point in the box's corner outside a hexagon misses, its middle hits when filled. Labels: a centre label's layout box lies in the text box; `person`'s is in the lower part; `labelsFit` false for a long text in a small cloud, true for a rectangle as before.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** `npm test` PASS. **Step 5: Commit**.

### Task 3: Operations, diagram, layout, describe, MCP text

**Files:** Modify `src/core/ops.ts`, `src/core/diagram.ts`, `src/core/autoLayout.ts`, `src/mcp/server.ts`; tests `tests/ops.test.ts`, `tests/diagram.test.ts`, `tests/mcp.test.ts`, `scripts/mcp-check.mjs`.

- `create`: `element.type` one of the eight makes a rectangle with that shape, sized by the catalogue and grown until `labelsFit`. `update set.shape`: any of the eleven to any other. `describe`: `type` is `shapeOf(el) ?? el.type`. Warning "label too big" uses `labelsFit`. A shaped rectangle is no frame (`frameAround` already takes only `rectangle`/`ellipse` by `type`; `layoutTree`, diagram groups and its frames read from places skip shaped ones). Diagram: `nodes[].shape` takes the eleven; an icon needs a plain rectangle.
- `server.ts`: `SHAPE_HELP` in the instructions (diagram and create), one line "say the role by the shape; the same role, the same shape; when unsure, rectangle".
- [ ] **Step 1: Failing tests** (ops, diagram: the two finished scenes of the spec's ch. 10 with no warnings; every refusal and Review Focus 4, 5). **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run mcp-check` PASS. **Step 5: Commit**.

### Task 4: The 形 row, smoke, samples, docs

**Files:** Create `src/editor/shapePicker.ts`; modify `src/index.html` (one empty section), `src/style.css`, `src/editor/panel.ts`, `src/editor/editor.ts`, `src/app.ts`, `scripts/smoke/restore.cjs`, `scripts/check-package.mjs`, `README.md`, `docs/architecture.md`, ledger.

- `index.html`: `<section data-section="shape"><h3>形</h3><div class="row shape-row" id="shape-row"></div></section>` — nothing per shape. `shapePicker.ts` (`installShapePicker(editor)`) fills the row from `SHAPE_CATALOG`: one button per entry (`data-shape-name`, tooltip and aria-label = the Japanese label), its icon an inline SVG made from `shapeParts(name, box)`; a click applies `update set.shape` to every chosen box in one `editor.applyOps`. The panel shows the section when every chosen element has a `shapeOf`, and marks the shape they all share.
- [ ] **Step 1: Smoke checks (failing):** the row shows for a rectangle, an ellipse and a cylinder, not for a text or a mixed choice with a line; it has eleven buttons named as the catalogue; pressing 円柱 makes the chosen rectangle a cylinder (same id), marks the button, and one undo makes it a rectangle again; pressing the shape it has adds no undo step; each of the eight drawn: ink inside its box, and for hexagon the box's top-left corner pixel is background; save and open keeps the shapes; a line to a cloud ends near its outline.
- [ ] **Step 2:** FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run smoke`, `npm run mcp-check`, `npm run dist && npm run check-package` PASS.
- [ ] **Step 5:** Samples in `.superpowers/more-shapes-shots/` (the eight in a row; an architecture diagram and a flowchart using them; the style panel's row). README, architecture, ledger. **Commit**.
