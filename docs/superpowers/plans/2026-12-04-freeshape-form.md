# Freeshape form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A freeshape's 形 (hand / straight / orthogonal) picked in the style panel reshapes it, keeping the hand points to go back.

**Architecture:** Pure reshaping in `src/core/freeshapeForm.ts`; the element carries `form` and `handPoints`; rendering of non-hand forms is a rough.js polygon; the panel routes `form` like the block arrow's `double`.

**Tech Stack:** TypeScript, rough.js, node:test, Electron smoke.

**Spec:** docs/superpowers/specs/2026-12-04-freeshape-form-design.md

## Global Constraints
- No new dependencies. No `any` / `@ts-ignore`, no new `as` / `!`. Editor modules don't import each other; elements change only via editor.setElements.
- File version stays 2; the sample is regenerated only by `node tests/fixtures/makeAllElements.ts`, in its own commit.
- Toasts verbatim: 「直交に整えられないため、直線にしました」「形を整えられませんでした」.

## Review Focus
- Resizing a straight/orthogonal freeshape then going back to hand: the hand line fits the new box (handPoints transformed with points).
- A file with `form: 'orthogonal'` and no handPoints: opens, and going to hand keeps the polygon.
- Style paste from a straight freeshape onto a hand one: reshaped, not just relabelled.
- A tiny freeshape (a few px): reshaping never throws, falls back.
- Undo after a form change restores points and handPoints in one step.

---

### Task 1: Reshaping functions
**Files:** Create `src/core/freeshapeForm.ts`; Test `tests/freeshapeForm.test.ts`
**Produces:** `type FreeshapeForm = 'hand' | 'straight' | 'orthogonal'`; `FREESHAPE_FORMS`; `simplifyClosed(points: readonly Point[], eps: number): number[]` (kept indices); `straighten(points): Point[] | null`; `orthogonalize(points): Point[] | null`; `reform(el: FreeshapeElement, form: FreeshapeForm): { el: FreeshapeElement; form: FreeshapeForm }`.
- [ ] Tests: wobbly rectangle → 4 axis-aligned corners near the true ones (±3); L → 6 vertices with the notch; U → 8; T → 8; stairs (3 steps) → 8; slanted triangle → orthogonal null, straight 3 vertices; reform orthogonal on triangle gives form 'straight'; reform hand restores the hand points and drops handPoints; a 3-point tiny shape never throws.
- [ ] Implement; `npm test` green; commit.

### Task 2: Data, file, transforms
**Files:** `src/core/types.ts`, `src/core/elements.ts` (createElement form 'hand'; STYLE_SECTIONS freeshape gets 'form' before 'opacity'), `src/core/scene.ts`, `src/core/hit.ts` (fitToBox moves handPoints), `src/core/clipboard.ts` (applyStyleTo reforms a freeshape when `form` changes), `tests/fixtures/makeAllElements.ts`, sample.
- [ ] Tests: parse keeps form/handPoints, drops bad handPoints, unknown form → hand; resize then reform hand fits new box; applyStyleTo({form:'orthogonal'}) on a rect-like freeshape reshapes.
- [ ] Implement; regenerate sample (own commit); commit.

### Task 3: Rendering, panel, drawing, smoke, README
**Files:** `src/render.ts`, `src/index.html` (形 row), `src/editor/panel.ts`, `src/editor/editor.ts` (`currentFreeshapeStyle`), `src/app.ts`, `src/konai-api.ts`, `src/editor/pointer.ts`, `src/editor/commands.ts` (paste style next default), `scripts/smoke.cjs`, README.
- [ ] Smoke: panel shows 形 for freeshape; picking 直交 on a drawn wobbly square gives 4 points axis-aligned, sharp corners drawn; 手描き restores; undo one step; triangle → toast and 直線; with 直交 as next style a new drawing is orthogonal on release; save/open keeps form.
- [ ] `npm test`, `npm run smoke`, `npm run dist`, `npm run check-package`; commit.
