# Auto Layout (Dagre) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `layout` operation that places named things in ranks from their connections (Dagre), usable from `apply_ops` (MCP) and from the style panel's 配置 section.

**Architecture:** A new pure module `src/core/autoLayout.ts` (the only file importing Dagre) takes a tree of boxes (frames hold children), the relations and the settings, and returns the moved elements. Frames are laid out innermost first, each as its own flat Dagre graph, then stand as one box outside. `core/ops.ts` gets a `layout` case that builds the tree from the scene and calls it; lines follow through the existing `updateBoundArrows`.

**Tech Stack:** TypeScript (run directly by Node ≥ 22.18), `@dagrejs/dagre` 3.1.4 (MIT, bundled by esbuild), `node --test`, Electron smoke tests.

**Spec:** `docs/superpowers/specs/2026-12-14-auto-layout-design.md` — read it first; this plan argues from it.

## Global Constraints

- `@dagrejs/dagre` exactly `3.1.4` in `devDependencies` (no `^`); imported only in `src/core/autoLayout.ts` as `import { Graph, layout } from '@dagrejs/dagre'`. Graph: `new Graph({ multigraph: true })`, never `compound`, never `setParent`.
- `core/` stays pure: no DOM, no randomness, no clock. Same input → same output.
- Only moves: sizes, angles and styles never change, except a frame refitted round its children.
- All or nothing; a `layout` that changes nothing returns the same element objects (no undo step).
- Results are whole numbers (px): every unit moves by a whole-number delta.
- Defaults: `direction` `TB`, `nodesep` 40, `ranksep` 60, `sides` `flow`. Limits: at most 500 boxes, 2000 relations; `nodesep`, `ranksep` 0–1000.
- Frame padding 24 px plus a top label's line, the same numbers as `contains` (`frameAround` in `ops.ts`).
- No names, icons, wording, fonts or code from existing products. UI wording in Japanese; code comments and commit messages in English, as in the repo.
- Commit trailer: `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Work on `feat/auto-layout`; do not merge to main.
- `npm test` (typecheck + unit) passes at the end of every task.

## Review Focus

1. A rectangle with an icon laid over it, both named, not grouped — the rectangle is taken as a frame and refitted (documented limit); the same pair as a `group` stays one box, untouched inside. (Task 2)
2. A line connected to the frame itself, and a line from a child to its own frame — laid out without a throw; the child-to-own-frame line is ignored for ranking. (Task 2)
3. Two lines between the same pair, and A→B with B→A — both keep their ends on the shapes; neither is dropped (multigraph edge names = line ids). (Task 3)
4. `ids` that come to fewer than two boxes (one group; one shape plus its bound lines) — refused with an error naming the reason, nothing changes. (Task 4)
5. `x`/`y` or a wide graph that would push an element beyond ±100000, and any throw from Dagre — the whole list is refused, the scene unchanged. (Task 4)

## File Structure

| File | Responsibility |
|---|---|
| `src/core/autoLayout.ts` (new) | Tree of boxes from the scene (`layoutTree`), the Dagre layout per level, frame refit, line sides and waypoints (`autoLayout`) |
| `src/core/ops.ts` | `layout` case: checks, resolves ids, calls the two functions; `frameAround` takes its padding from `autoLayout.ts` |
| `src/mcp/server.ts` | `layout` in the instructions |
| `src/editor/layoutTools.ts`, `src/index.html`, `src/style.css` | The 自動 row of the 配置 section |
| `tests/autoLayout.test.ts` (new), `tests/ops.test.ts`, `tests/mcp.test.ts`, `scripts/smoke/restore.cjs`, `scripts/mcp-check.mjs`, `scripts/check-package.mjs` | Tests |
| `package.json`, `package-lock.json`, `THIRD_PARTY_LICENSES.md`, `src/assets/licenses/dagre.txt`, `README.md`, `docs/architecture.md` | Dependency, licences, docs |

---

### Task 1: Dagre and a flat layout of boxes

**Files:** Create `src/core/autoLayout.ts`, `tests/autoLayout.test.ts`, `src/assets/licenses/dagre.txt`; modify `package.json`, `package-lock.json`, `THIRD_PARTY_LICENSES.md`.

**Interfaces (produced, `src/core/autoLayout.ts`):**

```ts
export type LayoutDirection = 'TB' | 'LR' | 'BT' | 'RL';
export const LAYOUT_DIRECTIONS: readonly LayoutDirection[];
export const DEFAULT_NODESEP = 40, DEFAULT_RANKSEP = 60, MAX_LAYOUT_BOXES = 500, MAX_LAYOUT_EDGES = 2000;
/** One box to place: the elements that move with it, its box, and (a frame) the frame's id and children. */
export interface LayoutNode { ids: string[]; box: Box; frame?: string; children?: LayoutNode[] }
export interface AutoLayoutOptions {
  direction: LayoutDirection; nodesep: number; ranksep: number;
  /** The top-left of everything laid out; null: where it was. */
  origin: Point | null;
  sides: 'flow' | 'keep';
}
/** Relations as pairs of element ids; null: read from the lines connected at both ends. */
export type LayoutEdges = readonly (readonly [string, string])[] | null;
/** The elements with `roots` laid out, or why not (too many boxes or relations, Dagre failed). Unchanged elements are the same objects. */
export function autoLayout(elements: readonly DrawElement[], roots: readonly LayoutNode[], edges: LayoutEdges, opts: AutoLayoutOptions, measure: MeasureFn): DrawElement[] | string;
```

In this task `children`, `frame`, `sides` and waypoints are not used yet: `autoLayout` lays out `roots` as one flat graph and moves each node's `ids` with `move` (from `hit.ts`) by `round(new top-left) − box top-left`. Node size = `box`. Dagre returns centres: `left = x − width / 2`. The whole is shifted so its top-left is `origin`, or the top-left of the union of the roots' boxes before. Nodes are added in `roots` order; edges read from lines (`isLinear`, both bindings set) map each bound element id to the root whose `ids` hold it; an edge within one root is left out; the edge's name is the line's id. Explicit `edges` pairs are named by their index. Any throw from `layout(g)` is caught and returned as `'could not lay these out'`.

- [ ] **Step 1: Add the dependency and licences.** `npm install --save-dev --save-exact @dagrejs/dagre@3.1.4`. Copy `node_modules/@dagrejs/dagre/LICENSE` and `node_modules/@dagrejs/graphlib/LICENSE` into `src/assets/licenses/dagre.txt` (one after the other, each under a line naming its package and version). Add one row to the ライブラリ table of `THIRD_PARTY_LICENSES.md`: `Dagre（@dagrejs/dagre 3.1.4・@dagrejs/graphlib 4.0.8、out/app.js と out/mcp.cjs に同梱）| MIT | Copyright (c) 2012-2014 Chris Pettitt | src/assets/licenses/dagre.txt`.
- [ ] **Step 2: Write failing tests** in `tests/autoLayout.test.ts`. Helpers: `rect(id, x, y, w = 160, h = 80)` via `createElement` + overrides, `arrow(id, from, to)` with `startBinding`/`endBinding`, `nodes(els, ids)` = `layoutTargets(els, ids, null)` mapped to `LayoutNode`, `OPTS = { direction: 'TB', nodesep: 40, ranksep: 60, origin: null, sides: 'flow' }`, `measure = (t, size) => t.length * size * 0.6`. Tests:
  - `three boxes in a chain stand in three ranks`: a, b, c all at (0, 0), arrows a→b, b→c → `a.y < b.y < c.y`, `b.y − (a.y + 80) === 60`, all three `x` equal, no two boxes overlap, every `x`, `y` is an integer.
  - `the whole keeps its top-left`: boxes at (300, 200), (900, 50), (40, 700) → the union's top-left after is (40, 50). With `origin: [10, 20]` it is (10, 20).
  - `each direction`: `LR` → `a.x < b.x` and equal `y`; `BT` → `a.y > b.y`; `RL` → `a.x > b.x`.
  - `nodesep and ranksep`: a→b, a→c with `nodesep: 100` → `c.x − (b.x + 160) === 100`; `ranksep: 120` → rank gap 120.
  - `edges given are used instead of the lines`: arrows a→b, explicit `[['b', 'a']]` → `b.y < a.y`.
  - `a cycle and loose boxes are laid out`: a→b, b→a, and d with no line → no overlap, no throw.
  - `twice changes nothing`: `autoLayout(r1, nodes(r1), …)` returns elements each `===` those of `r1`.
  - `the same input gives the same result`: two runs from the same start are `deepEqual`.
  - `a turned shape is placed by its outer box and keeps its angle`: rect with `angle: Math.PI / 4` → angle unchanged, its `outerBounds` overlaps no other box.
  - `a table and a note keep their sizes`; `a group moves whole`: two members keep their offset to each other.
  - `too many boxes`: 501 roots → a string containing `500`.
- [ ] **Step 3: Run** `node --test tests/autoLayout.test.ts` — FAIL (module not found).
- [ ] **Step 4: Implement** `autoLayout` as described above.
- [ ] **Step 5: Run** `npm test` — PASS. Run `npm run build` — no warnings (Dagre bundles for the browser and for Node).
- [ ] **Step 6: Commit** `feat: auto layout of boxes with Dagre (core/autoLayout.ts)`.

### Task 2: Frames, innermost first

**Files:** Modify `src/core/autoLayout.ts`, `src/core/ops.ts` (`frameAround` only), `tests/autoLayout.test.ts`.

**Interfaces:**
- Consumes: `LayoutTarget`, `layoutTargets` (`core/layout.ts`); `LayoutNode`, `autoLayout` (Task 1).
- Produces:

```ts
/** Room between a frame and what it holds (moved here from ops.ts). */
export const FRAME_PADDING = 24;
/** The height a frame's top label takes above what it holds (0 without one). */
export function frameTitleRoom(el: DrawElement): number;
/**
 * The boxes to lay out as a tree. A target that is one unturned rectangle or ellipse whose box holds another
 * target's box whole is a frame (`frame` = its id, `children` = the targets it holds directly; each child's
 * parent is the smallest frame holding it). Elements not in any target that lie whole inside a target's box
 * (lines connected to a shape apart) join the smallest such target's `ids`.
 */
export function layoutTree(elements: readonly DrawElement[], targets: readonly LayoutTarget[]): LayoutNode[];
```

`autoLayout` now recurses: for a node with `children`, lay the children out first (same options, `origin` = the top-left of the children's union before), then set the frame element to `x = left − 24`, `y = top − 24 − title`, `width = w + 48`, `height = h + 48 + title` round the children's new union, and use that box as the node's box one level up. Moving a frame node at an outer level moves its frame element and all its descendants' `ids`. Relations per level: each end is lifted to the node of that level that holds it (itself or an ancestor); an edge whose two ends come to the same node, or whose one end is a frame and the other inside that frame, is left out at that level and (the first kind) passed down. `frameAround` in `ops.ts` imports `FRAME_PADDING` and uses the same title height (`size * 0.7 * LINE_HEIGHT + LABEL_PADDING`, `size` = `labelSize ?? DEFAULT_LABEL_SIZE`, when a label key starts with `top`) through one shared helper taking `(labels, labelSize)`; `frameTitleRoom(el)` calls it.

- [ ] **Step 1: Write failing tests:**
  - `layoutTree finds frames`: frame F (0, 0, 600×400) holding a and b, x outside → roots are F and x; F has `frame: 'F'` and children a, b. A frame inside a frame nests. A turned rectangle and a diamond holding things are not frames (their held things are separate roots).
  - `things not named ride with what holds them`: F holds a, b; targets are F and x only → `layoutTree` gives F no `children` and `ids` F, a, b.
  - `a frame's insides are laid out and the frame refitted`: targets F, a, b (a→b) → after: `F.x === min(a.x, b.x) − 24`, `F.width === union width + 48`, same for y and height.
  - `a frame with a top label leaves room for it`: F with `labels: { topLeft: 'APP' }` → `F.y === top − 24 − frameTitleRoom(F)`; the value equals what `{op:'create', element:{type:'rectangle', contains:[…], labels:{topLeft:'APP'}}}` gives for the same members (compare through `applyOps`).
  - `a frame stands as one box outside`: x→a (a in F), F→y → `x` above F above `y`; a and b keep their place inside F relative to F.
  - `nested frames`: G holds F holds a, b; G also holds c → all refitted, no overlap among siblings, G holds F holds a.
  - Review Focus 1: `an icon on a card, grouped, stays as it is`: rectangle and image sharing a `groupIds` entry → one root, the image's offset to the rectangle unchanged, the rectangle's size unchanged. And `…not grouped, the card is refitted round the icon` (pins the documented limit).
  - Review Focus 2: `a line connected to the frame itself is laid out`: x→F, a→b inside F → no string result, x above F. `a line from a child to its own frame is ignored for ranking`: a→F → no throw, result an array.
  - `twice changes nothing` with frames.
  - existing `tests/ops.test.ts` frame tests still pass (padding moved, not changed).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: auto layout of frames, innermost first`.

### Task 3: Lines — sides, waypoints, labels

**Files:** Modify `src/core/autoLayout.ts`, `tests/autoLayout.test.ts`.

**Interfaces:** Consumes `turnedSide`, `isLinear` (`bindings.ts`), `SIDES` (`route.ts`), `labelBoxes`/label sizes (`labels.ts`). Produces no new exports: `autoLayout` now also changes the lines it used.

Which lines: every line or arrow with both ends bound to elements inside the laid-out tree (any level), whether or not `edges` was given. For each, after the boxes are placed:
- `sides: 'flow'`: compare the two bound elements' outer-box centres along the flow axis (y for `TB`/`BT`, x for `LR`/`RL`). The end whose shape is earlier along the axis leaves by the side facing the later one, the other enters by the opposite side (`TB`, from above to below: `bottom` → `top`; from below to above: `top` → `bottom`). Centres less than 1 px apart on that axis: the two sides facing each other on the cross axis. The screen side is turned back into the shape's own side (the side `s` with `turnedSide(s, shape.angle) === screenSide`). The binding becomes `{ elementId, side }` (`at` dropped).
- `sides: 'keep'`: bindings untouched.
- A `route: 'straight'` line with more than two points is cut to its two ends (points, `width`, `height` as `withRoute` does).
- Waypoints: when the line's own Dagre edge at its level has `points.length > 3`, and the line is `route: 'straight'`, its points become first end, Dagre's inner points (rounded, shifted with the level, points in line with both neighbours left out), last end — relative to `x`, `y` as line points are, `angle` 0. Elbows and curves are left to `updateBoundArrows`.
- A line with a `label` gives its Dagre edge `{ width, height, labelpos: 'c' }`: width = the widest label line by `measure(line, labelSize ?? 14, labelFont ?? DEFAULT_FONT)`, height = lines × size × `LINE_HEIGHT`.

- [ ] **Step 1: Write failing tests** (each runs `updateBoundArrows(autoLayout(…))` where ends are checked):
  - `a line keeps its route, label, arrowheads and ends`: elbow arrow with `label: 'https'`, `startArrowhead: 'triangle'` → all equal after; `startBinding.elementId`/`endBinding.elementId` unchanged.
  - `flow sides in each direction`: a→b → `TB`: `bottom`/`top`; `LR`: `right`/`left`; `BT`: `top`/`bottom`; `RL`: `left`/`right`. `at` given before is gone.
  - `a line against the flow`: a→b, b→c, c→a → c→a has `startBinding.side === 'top'`, `endBinding.side === 'bottom'` in `TB`.
  - `a turned shape gets its own side`: b turned by `Math.PI / 2`, `TB`, a→b → `endBinding.side === 'left'` (its left faces up on screen).
  - `keep leaves sides and places alone`: binding `{ side: 'right', at: 0.25 }` unchanged with `sides: 'keep'`.
  - `old waypoints are dropped`: straight a→b with 4 points → 2 points after.
  - `a line over two ranks goes round the box between`: a→b, b→c, a→c all straight → a→c has more than 2 points, and no stretch of it crosses b's box (segment–box test in the test file); a→b has exactly 2.
  - `an elbow or a curve over two ranks keeps its computed route`: a→c as elbow → `route === 'elbow'`, points as `updateBoundArrows` gives.
  - `a labelled line widens the ranks`: a→b with `label: 'a long label here'`, `LR` → the gap between a and b is greater than 60 and at least the label's measured width.
  - Review Focus 3: `two lines between the same pair, and one each way`: a→b twice and b→a → three lines still bound at both ends, three different end points on a's bottom side.
  - `twice changes nothing` with lines, sides and waypoints (second run after `updateBoundArrows`).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4:** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat: auto layout sets line sides and routes long lines round boxes`.

### Task 4: The `layout` operation and MCP

**Files:** Modify `src/core/ops.ts`, `src/mcp/server.ts`, `tests/ops.test.ts`, `tests/mcp.test.ts`, `scripts/mcp-check.mjs`.

**Interfaces:**
- Consumes: `layoutTree`, `autoLayout`, `LAYOUT_DIRECTIONS`, `DEFAULT_NODESEP`, `DEFAULT_RANKSEP`, `MAX_LAYOUT_EDGES` (Tasks 1–3); `layoutTargets`, `resolveAll`, `withinOf`, `sharedGroups`, `resolve`, `num` (in `ops.ts`).
- Produces: `{ op: 'layout', ids, direction?, edges?, nodesep?, ranksep?, x?, y?, sides?, within? }`.

The case, in order: `which = resolveAll(op.ids, 'ids')`; targets as `align` does (including the "all of one group → inside it" fallback); fewer than two → `OpError('layout needs at least two things (a whole group counts as one)')`; `direction` (default `TB`) not in `LAYOUT_DIRECTIONS` → `'direction must be TB, LR, BT or RL'`; `sides` (default `flow`) → `'sides must be flow or keep'`; `nodesep`/`ranksep` via `num(v, name, 0, 1000)`; `x`/`y` via `num` — both or neither (`'give both x and y, or neither'`); `edges`: a list of at most 2000 `[from, to]` pairs (`'edges must be a list of at most 2000 [from, to] pairs'`), each end `resolve`d and required to be in a target or inside the tree (`'edges[i]: … is not among the things laid out'`); then `autoLayout(els, layoutTree(els, targets), edges, opts, ctx.measure)`; a string result → `OpError(result)`. The default branch's list of op names gains `layout`.

- [ ] **Step 1: Write failing tests** in `tests/ops.test.ts`:
  - `layout: create, connect and lay out in one list`: the spec's completion scene, every `x`, `y` 0 — user, proxy, lb; frame APP holding ws1–ws3 (`contains`); mongo, minio, mysql; arrows user→proxy→lb, lb→ws1..3, ws1→mongo, ws2→minio, ws3→mysql, and one over ranks user→lb; then `{op:'layout', ids:[all refs incl. the frame], direction:'TB'}` → `ok`, `warnings` has no entry starting `overlap:` nor `line across a shape:`.
  - `layout: a ref and a group id name things`; `layout: within lays out inside a group`.
  - each refusal of the spec's 4.1 with its message and `index`; after each, the elements passed in are untouched.
  - Review Focus 4: `ids` = one group → refused; `ids` = one shape and an arrow bound to it → refused.
  - Review Focus 5: `x: 99990, y: 0` with three 160-wide boxes in `LR` → `ok: false`, error mentions the drawing area. In `tests/autoLayout.test.ts`: explicit `edges` naming an id that is in no root → `autoLayout` returns a string (it never throws and never lets Dagre make a node of its own).
  - `layout: twice records nothing`: second `applyOps` returns every element `===`.
  - `layout: the result reads back from a file` (no error from the final check; waypoints and sides survive `parse(serialize(…))`).
- [ ] **Step 2:** tests in `tests/mcp.test.ts`: `apply_ops with layout, then undo` (file text equal to before), and `expectedRevision` refused when stale.
- [ ] **Step 3: Run** — FAIL. **Step 4: Implement** the case.
- [ ] **Step 5: MCP instructions** (`INSTRUCTIONS` in `server.ts`), after the align paragraph:

```
- layout: {op:"layout", ids, direction?:"TB"|"LR"|"BT"|"RL", nodesep?, ranksep?, x?, y?, edges?:[[from,to],...], sides?:"flow"|"keep"}
  places things in ranks from the lines that connect them (edges: relations to use instead). The easy way to draw:
  create everything at x:0, y:0, connect, then one layout — no coordinates to work out. A frame (contains) named
  with the things inside it has its insides laid out and is fitted round them; named alone it moves with what it
  holds. Things laid over each other on purpose (an icon on a box) must be one group first. Lines keep their route,
  label and arrowheads; their sides follow the flow (sides:"keep" leaves sides and "at" as they are); a straight
  line over several ranks is led round the boxes between. x, y: the top-left of the whole (as it was when left out).
```
  Also change the instructions' first paragraph hint "Handy after a rough placement: create, then align and space." to end "…; for boxes and arrows, use layout."
- [ ] **Step 6:** `scripts/mcp-check.mjs`: after its existing `apply_ops`, one `apply_ops` with a `layout` over the shapes it made; check `isError` is not set.
- [ ] **Step 7:** `npm test` — PASS; `npm run mcp-check` — PASS.
- [ ] **Step 8: Commit** `feat: layout operation (ops, MCP)`.

### Task 5: The 自動 row in the 配置 section

**Files:** Modify `src/index.html`, `src/style.css`, `src/editor/layoutTools.ts`, `scripts/smoke/restore.cjs`.

**Interfaces:** Consumes the `layout` op through `editor.applyOps` (Task 4) and the section's existing `run(op, failMessage)` helper.

- In `src/index.html`, a fourth row in `section[data-section="layout"]`: `<div class="row layout-row layout-auto"><span class="layout-unit">自動</span><button data-auto-layout="TB" data-tip="つながりに沿って上から下へ並べる" aria-label="つながりに沿って上から下へ並べる">…</button><button data-auto-layout="LR" data-tip="つながりに沿って左から右へ並べる" aria-label="つながりに沿って左から右へ並べる">…</button></div>`. Icons: own inline SVGs in the row's existing style (24×24, `stroke="currentColor"`, three small rounded boxes joined by lines, stacked for TB and side by side for LR, the joining lines in `var(--accent)`).
- In `layoutTools.ts`'s click handler: `btn.dataset.autoLayout` of `TB` or `LR` → `run({ op: 'layout', direction }, '自動で並べられませんでした')`.

- [ ] **Step 1: Smoke checks** in `scripts/smoke/restore.cjs` beside the existing 配置 checks: the row is shown with two shapes chosen and not with one group alone; three overlapping rectangles joined a→b→c, all chosen, click `[data-auto-layout="TB"]` → no two boxes overlap and `a.y < b.y < c.y`; one undo puts every `x`, `y` back; clicking the same button again after a layout adds no undo step (revision unchanged); `[data-auto-layout="LR"]` → `a.x < b.x < c.x`; a group among the chosen keeps its members' offsets.
- [ ] **Step 2: Run** `npm run smoke` — the new checks FAIL. **Step 3: Implement.**
- [ ] **Step 4:** `npm test`, `npm run smoke` — PASS.
- [ ] **Step 5: Commit** `feat: 自動 row in the 配置 section`.

### Task 6: Package check and docs

**Files:** Modify `scripts/check-package.mjs`, `README.md`, `docs/architecture.md`; create `docs/superpowers/2026-12-14-auto-layout-ledger.md` (the ledger, in the form of `docs/superpowers/2026-12-14-table-colors-ledger.md`).

- [ ] **Step 1:** `scripts/check-package.mjs`: one check that the package contains `src/assets/licenses/dagre.txt`, and one that the packaged MCP server answers an `apply_ops` with a `layout` (beside its existing MCP-mode check).
- [ ] **Step 2:** `README.md`: 使い方 — the 自動 row (one line); MCP — `layout` in the operations list and a request example ("箱と矢印だけ作って、layout で並べて"); the limit about grouping an icon on a box.
- [ ] **Step 3:** `docs/architecture.md`: dependency table row (`@dagrejs/dagre` 3.1.4, bundled into `out/app.js` and `out/mcp.cjs`), file table row for `core/autoLayout.ts`, a new section `5.19 自動レイアウト` (boxes and units, frames innermost first, lines: sides and waypoints, the op and its refusals, the panel row, what is left for later — spec ch. 8), and `layout` in 5.13's list of operations.
- [ ] **Step 4:** `npm test`, `npm run smoke`, `npm run mcp-check`, `npm run dist && npm run check-package` — all PASS; record the counts in the commit message body.
- [ ] **Step 5:** Write the ledger (what was built, test counts, decisions made while building, what is left). Commit `docs: auto layout`.
