# Arrowheads Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Arrowhead kinds (＜ `'arrow'`, ▲ `'triangle'`) per end and a size (小 15 / 中 30 / 大 45) per line, in the file, the panel and ops/MCP.

**Architecture:** `Arrowhead = 'arrow' | 'triangle'` replaces the `'arrow'` literal in types; `arrowheadSize?: ArrowheadSize` on `LinearElement` (missing = medium). Size is a next style in `currentLineStyle`. Rendering in `src/render.ts` (`arrowheadLines` gets the size; ▲ is a solid rough polygon in the stroke colour).

**Spec:** docs/superpowers/specs/2026-12-08-arrowheads-design.md

## Global Constraints

- Old files unchanged in look: `'arrow'` stays ＜; no `arrowheadSize` = 30 px.
- Sizes: `ARROWHEAD_SIZES = { small: 15, medium: 30, large: 45 }`, capped at half the line's length.
- Parse: unknown arrowhead → as today (arrow's end: ＜; else none); unknown size → field dropped.
- No `any`, `@ts-ignore`, new `as`, `!`, `as const`. Trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Fixture regenerated in its own commit.

## Review Focus

1. An old file (arrowheads `'arrow'`, no size) — opens and draws exactly as before (scene test round-trip; fixture diff only where a size is added).
2. Ops `update` with `endArrowhead: 'star'` or `arrowheadSize: 'huge'` — refused with an error, nothing changes (ops test).
3. A line with no arrowheads selected — size row hidden; choosing ▲ on it shows the row (smoke).
4. A very short arrow with 大 — head no longer than half the line (unit test on `arrowheadLength`).
5. Copy style from a 大 ▲ arrow onto a plain line — size moves, the line's own heads follow pickStyle as today (clipboard test).

---

### Task 1: Types, file, ops, render

**Files:** `src/core/types.ts`, `src/core/scene.ts`, `src/core/route.ts` (LineStyle gains `arrowheadSize`), `src/core/elements.ts` (STYLE_SECTIONS line/arrow add `'arrowheadSize'`), `src/core/ops.ts` (finishCreate/connect keys; `update` validates the three fields; describeScene shows them if it shows arrowheads), `src/render.ts`, `src/mcp/server.ts`; tests `tests/scene.test.ts`, `tests/route.test.ts`, `tests/ops.test.ts`, `tests/clipboard.test.ts` (or where applyStyleTo is tested), new `tests/arrowheads.test.ts`.

**Interfaces:**
- `export type Arrowhead = 'arrow' | 'triangle'`; `export type ArrowheadSize = 'small' | 'medium' | 'large'` (types.ts); `StyleProp` and `StylePatch` gain `arrowheadSize`.
- `src/core/arrowheads.ts`: `ARROWHEAD_SIZES`, `isArrowhead(v): v is Arrowhead`, `isArrowheadSize(v): v is ArrowheadSize`, `arrowheadLength(el: LinearElement): number` (size px, min with half the polyline length).

- [ ] Step 1: failing tests — scene keeps `'triangle'` and `arrowheadSize: 'large'`, drops `arrowheadSize: 'huge'`, `startArrowhead: 'star'` → null; `arrowheadLength` 15/30/45 on a 200 px line, 20 on a 40 px line with large; `applyStyleTo(line, {arrowheadSize:'large'})`; ops create arrow with `endArrowhead:'triangle', arrowheadSize:'small'`; update with `'star'` / `'huge'` → error.
- [ ] Step 2: run, fail. Step 3: implement (render: `triangle` → `g.polygon([tip, back1, back2], {...headOpts, fill: strokeColor, fillStyle: 'solid'})`). Step 4: `npm test` pass. Step 5: commit `feat: arrowhead kinds and sizes in the file, ops and drawing`.

### Task 2: Panel

**Files:** `src/index.html` (start row: なし / ← / ◀ `data-value="triangle"`; end row: なし / → / ▶; new section `data-section="arrowheadSize"` 矢じりの大きさ, `data-prop="arrowheadSize"` small/medium/large 小中大), `src/editor/panel.ts` (value of arrowhead rows passes `triangle`; patch keeps triangle; arrowheadSize is a lineProp; row shown when a selected line has a head, or no selection and the arrow tool), `src/editor/commands.ts` (paste style: `arrowheadSize` into currentLineStyle), `scripts/smoke/restore.cjs`.

- [ ] Step 1: smoke checks: ▶ on an arrow → `endArrowhead 'triangle'`; size row hidden for a plain line, shown for an arrow; 大 → element `arrowheadSize 'large'` and `currentLineStyle.arrowheadSize 'large'`, saved in prefs; one undo restores. Step 2: fail. Step 3: implement. Step 4: `npm test`, smoke pass. Step 5: commit `feat: arrowhead kind and size in the style panel`.

### Task 3: Sample, docs, checks

- [ ] Fixture: one arrow with `'triangle'` + `arrowheadSize: 'large'`; regenerate, own commit. README (使い方 and file format), architecture, MCP instructions. mcp-check, dist + check-package. Commit `docs: arrowhead kinds and sizes`.
