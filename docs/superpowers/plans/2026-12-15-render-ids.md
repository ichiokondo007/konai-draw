# Render With Ids Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `render` with `showIds: true` returns the picture with a small tag at every element (its key, else the start of its id) and a text table of tag → the name to write in operations, so an LLM points at the right element.

**Architecture:** A pure module `src/core/idTags.ts` decides each tag's text and place (in output pixels) and builds the table. The export in `src/editor/files.ts` draws the tags over the finished picture when asked (only `renderDrawing` asks); `--konai-ids` carries the request from the MCP server to the headless app; the server adds the table as text. Nothing is stored.

**Tech Stack:** TypeScript (Node ≥ 22.18), Canvas 2D, `node --test`, Electron smoke tests.

**Spec:** `docs/superpowers/specs/2026-12-15-render-ids-design.md`.

## Global Constraints

- The purpose is that an LLM names the right element in its next `apply_ops` / `diagram`. No polish for people, nothing on the app's screen.
- A tag is not an element: never in the file, undo, describe, warnings, the screen or a person's PNG export. `render` without `showIds` gives the same bytes as before.
- Tag text: the key (over 24 characters: first 23 + `…`); else the first 4 characters of the id, made longer until no other id starts with it and no key or other tag equals it.
- Tags are sized in output pixels: text 12 px, tag 16 px high, 4 px side padding, dark ground `#1e1e1e` at 85 %, white monospace text (`ui-monospace, monospace`), white 1 px edge.
- Every element gets one tag. A table gets one; group members each get theirs. With `region`, only elements whose outer box meets it.
- No randomness: the same drawing gives the same tags.
- The table: tab-separated `tag`, `use`, `type`, `text` (+ `group`), one row per tagged element in drawing order; `use` is the key, else the whole id.
- No names, wording, icons or fonts from existing products. Commit trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Branch `feat/render-ids`; no push, no merge.

## Review Focus

1. Two ids with the same first 4 characters, or an id starting with another element's key — tags differ and each names one element. (Task 1)
2. A drawing scaled down hard (4000 px wide → 1600) — tags stay 12 px text and inside the picture. (Tasks 1, 2)
3. Boxes close together, and a line with a label — tags do not lie on each other or on the label when a free place exists. (Task 1)
4. `region` given — only elements in it are tagged and listed; tags are kept inside the picture. (Tasks 1, 3)
5. `showIds` absent or false — the PNG is byte-equal to today's; no table. (Tasks 2, 3)

---

### Task 1: `core/idTags.ts`

**Files:** Create `src/core/idTags.ts`, `tests/idTags.test.ts`.

**Interfaces (produced):**

```ts
export const TAG_FONT_SIZE = 12, TAG_HEIGHT = 16, TAG_PADDING = 4, TAG_MARGIN = 20;
/** One tag as drawn: its element, text, box in output pixels, and the point on its element it belongs to. */
export interface IdTag { id: string; text: string; x: number; y: number; width: number; height: number; at: Point }
/** Each element's tag text, by id. */
export function tagTexts(elements: readonly DrawElement[]): Map<string, string>;
/** The elements a picture of `region` (null: everything) tags: those whose outer box meets it. */
export function taggedElements(elements: readonly DrawElement[], region: Box | null): DrawElement[];
/**
 * Where the tags go. `origin` is the scene point at the picture's pixel (0, 0), `scale` px per scene unit,
 * `width`/`height` the picture's size in px; `measure` gives a tag text's width in px; `avoid` are boxes in the
 * scene tags should not lie on (labels).
 */
export function placeTags(elements: readonly DrawElement[], texts: ReadonlyMap<string, string>, view: { origin: Point; scale: number; width: number; height: number }, measure: (text: string) => number, avoid: readonly Box[]): IdTag[];
/** The table of tags as text (see the spec, ch. 5). */
export function tagTable(elements: readonly DrawElement[], texts: ReadonlyMap<string, string>): string;
```

Places (output px, `b` = the element's outer box, `w` = tag width, `h` = 16): boxes — above-left `(b.x, b.y − h)`, above-right, below-left, below-right, inside top-left `(b.x + 2, b.y + 2)`; lines — at the point half-way along the path: above (level stretch) or right (upright stretch), then the other side, then the same two at ¼ and ¾. Each place is clamped into the picture. Taken in drawing order: the first place lying on no tag already placed, no `avoid` box and no other element's outer box (boxes that hold this element whole do not count); else the first lying on no tag and no `avoid` box; else the first. `at` is the box's corner the place belongs to, or the point on the line.

- [ ] **Step 1: Failing tests** (`tests/idTags.test.ts`; `measure = (t) => [...t].length * 7.2`):
  - `tag texts: the key, else the start of the id` — ids `abcd1111…`, `abcd2222…`, `wxyz…`, one with key `api`, one with key of 30 chars → `abcd1`, `abcd2`, `wxyz`, `api`, 23 chars + `…`; an id `apiX…` beside key `api` → not `api` (longer); same input twice → same map.
  - `one tag for every kind of element` — the fixture's full elements (`tests/fixtures/makeAllElements.ts`) → as many tags as elements, one per id; a table gets one.
  - `a box's tag sits above its top-left corner; a line's beside its middle` — exact px for a box at scene (100, 100) with origin (0, 0), scale 1 and scale 0.5 (the tag's width and height do not change with scale).
  - `tags keep clear of each other, of labels and of other boxes` — two boxes touching, a box right above another, a line with a label: no two tag boxes overlap; no tag overlaps an `avoid` box.
  - `tags stay inside the picture` — a box at the picture's top-left edge: `x ≥ 0`, `y ≥ 0`, right and bottom within.
  - `region: only what meets it is tagged` — `taggedElements` with a region.
  - `the table` — header, one row per element in order, `use` = key or whole id, `text` first line cut at 30, `group` = outermost group id, tabs.
- [ ] **Step 2:** run — FAIL. **Step 3: Implement.** **Step 4:** `npm test` — PASS. **Step 5: Commit** `feat: id tags — texts, places and the table (core/idTags.ts)`.

### Task 2: Drawing the tags in the export

**Files:** Modify `src/render.ts` (a `drawIdTags(ctx, tags)` function), `src/editor/files.ts` (`renderPng(elements, box, maxSide, ids = false)`; `renderDrawing(text, region, maxSide, showIds)`), `src/editor/editor.ts` and `src/app.ts` (the signature; `__konaiDebug.renderDrawing` passes it on and `__konaiDebug.idTags()` returns the tags of the last such render), `src/main/main.ts` (`--konai-ids`), `scripts/smoke/restore.cjs`.

- With ids and no region: the canvas is `TAG_MARGIN` px larger on every side (the scene is drawn shifted by it), so tags above the top row or beside the edge are whole. With a region the size is as without ids.
- Tags are drawn after the elements with the identity transform: a 3 px dot at `at`, a 1 px line from it to the tag's nearest corner when they are apart, the tag's ground and edge, its text.
- [ ] **Step 1: Smoke checks (failing):** `renderDrawing(text, null, 1600, false)` equals the data URL of today's call with three arguments; with `true` the URL differs, the picture is `2 × TAG_MARGIN` larger each way, `idTags()` has one tag per element with the texts `tagTexts` gives, and the pixel at each tag's middle-left padding is dark (`r, g, b < 90`); with a region, the size equals the region's render without ids.
- [ ] **Step 2:** `npm run smoke` — the new checks FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run smoke` — PASS. **Step 5: Commit** `feat: render draws id tags over the picture`.

### Task 3: MCP

**Files:** Modify `src/mcp/render.ts` (`renderCommand(..., ids)`, `renderFile(file, region, ids)`), `src/mcp/tools.ts` (`idTable(file, region)`), `src/mcp/server.ts` (`showIds`, the table as a text part, descriptions), `tests/mcp.test.ts`, `scripts/mcp-check.mjs`, `scripts/check-package.mjs`, `README.md`, `docs/architecture.md`, ledger.

- Tool description: `showIds: true` draws a tag at every element and adds a table. "A tag that is a key can be written in operations as it is. A tag that is the start of an id cannot: write the whole id from the table's `use` column."
- [ ] **Step 1: Failing tests:** `tests/mcp.test.ts` — `renderCommand` has `--konai-ids` only when asked; `tools.idTable` gives the table for a drawing with keys and without, and only the region's elements with a region. `mcp-check`: `render` with `showIds: true` → an image and a text part whose rows are the drawing's elements; without → the image alone.
- [ ] **Step 2:** run — FAIL. **Step 3: Implement.** **Step 4:** `npm test`, `npm run mcp-check`, `npm run smoke`, `npm run dist && npm run check-package` — PASS.
- [ ] **Step 5:** Sample pictures into `.superpowers/render-ids-shots/` (a diagram with keys; a drawing without keys; a crowded one or a region). README, architecture, ledger. **Commit** `feat: render showIds in MCP` and `docs: render with ids`.
