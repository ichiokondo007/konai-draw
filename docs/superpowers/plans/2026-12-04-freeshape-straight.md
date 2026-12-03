# Freeshape straight edges with Shift Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While drawing a freeshape, Shift held makes a straight edge from the point where it was pressed to the pointer; let go of Shift fixes the edge.

**Architecture:** A pure step function in `src/core/freeshape.ts` replaces `addPoint` for freeshapes in the pointer move handler; the draw action keeps the anchor index.

**Tech Stack:** TypeScript, node:test, Electron smoke (scripts/smoke.cjs).

**Spec:** docs/superpowers/specs/2026-12-04-freeshape-straight-design.md

## Global Constraints
- No `any` / `@ts-ignore`, no new `as` / `!`. Editor modules don't import each other.
- Pen and highlighter Shift behaviour unchanged. No angle snapping.

## Review Focus
- Shift pressed before the drag starts: the first edge starts at the start point (unit test: anchor at index 0).
- Shift pressed and released several times: each edge keeps its fixed end (unit test: two edges).
- Shift held when letting go near the start: closes as usual (smoke: square traced with Shift closes).

---

### Task 1: Straight step and wiring

**Files:**
- Modify: `src/core/freeshape.ts`, `src/editor/editor.ts:87` (draw action gains `anchor?: number | null`), `src/editor/pointer.ts` (draw case)
- Test: `tests/freeshape.test.ts`, `scripts/smoke.cjs` (freeshape section)

**Interfaces:**
- Produces: `stepFreeshape(el: FreeshapeElement, x: number, y: number, straight: boolean, anchor: number | null): { el: FreeshapeElement; anchor: number | null }` — not straight: `addPoint`, anchor null; straight: anchor = given or last index, points = points up to anchor plus (x, y).

- [ ] Step 1: unit test `straight edges while Shift is held`: from points [[0,0],[5,1],[10,0]], straight steps to (20,5),(30,30),(40,10) give 4 points ending [40,10], anchor 2; then a non-straight step to (41,11) appends (5 points, anchor null); width/height recomputed.
- [ ] Step 2: run `npm test` — fails (stepFreeshape missing).
- [ ] Step 3: implement; wire pointer.ts draw case for freeshape: `({ el, anchor } = stepFreeshape(..., e.shiftKey, action.anchor ?? null))`.
- [ ] Step 4: `npm test` passes.
- [ ] Step 5: smoke: freeshape drag with Shift held through a square trace → closed freeshape with ≤ 6 points, all on the square's sides; a freehand trace with Shift in the middle keeps many points before and after the straight edge.
- [ ] Step 6: `npm run smoke`, `npm run dist`, `npm run check-package` pass; commit.
