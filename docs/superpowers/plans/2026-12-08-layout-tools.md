# Layout Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Align (6 ways), distribute (2 directions) and fixed spacing for 2+ selection units, from a 配置 section of the style panel and from ops/MCP.

**Architecture:** Pure moves in `src/core/layout.ts` (targets = units with boxes; each returns per-target dx/dy). Ops `align` / `distribute` / `space` apply them with `move` and let bound lines follow. The panel section calls `editor.applyOps`.

**Spec:** docs/superpowers/specs/2026-12-08-layout-tools-design.md

## Global Constraints

- Targets: selection units (groups whole), lines/arrows with any bound end excluded; inside an entered group, its inner units (`within`).
- Boxes: `outerBounds`, a group's is the union. Sizes and angles never change.
- Distribute: 3+ targets, sorted by start (ties: drawing order), first and last kept; negative gap → refused. Space: 2+, gap 0–1000, first kept.
- Default gap 20, remembered in prefs with the direction (`layoutGap`, `layoutDirection`).
- One undo step; no change → nothing recorded. Project TS rules and commit trailer as before.

## Review Focus

1. A selection of one group only (2+ members) — panel section hidden (it is one target).
2. An arrow selected together with the two shapes it connects — arrow not a target, still connected after align.
3. Gap typed as empty / negative / 5000 — apply refused or clamped (input min 0 max 1000; invalid → toast, nothing changes).
4. Align run twice — second run records no undo step.
5. Distribute with overlapping shapes (negative gap) — toast, nothing changes.

---

### Task 1: `core/layout.ts` and ops

**Files:** Create `src/core/layout.ts`, `tests/layout.test.ts`; modify `src/core/ops.ts`, `src/mcp/server.ts`, `tests/ops.test.ts`.

**Interfaces (`src/core/layout.ts`):**
- `export type AlignTo = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'`; `export type Direction = 'horizontal' | 'vertical'`
- `export interface LayoutTarget { ids: string[]; box: Box }`
- `export function layoutTargets(elements: readonly DrawElement[], ids: Iterable<string>, editing: string | null): LayoutTarget[]` (drawing order of each unit's first member)
- `export function alignMoves(targets: readonly LayoutTarget[], to: AlignTo): Point[]`
- `export function distributeMoves(targets: readonly LayoutTarget[], dir: Direction): Point[] | null` (null: fewer than 3, or no room)
- `export function spaceMoves(targets: readonly LayoutTarget[], dir: Direction, gap: number): Point[]`
- ops: `{op:'align', ids, to, within?}`, `{op:'distribute', ids, direction, within?}`, `{op:'space', ids, direction, gap, within?}`; fewer targets than needed → error.

- [ ] Step 1: failing tests (the spec's list) → Step 2: run, fail → Step 3: implement → Step 4: pass, `npm test` → Step 5: commit `feat: align, distribute and fixed spacing (core/layout.ts, ops)`.

### Task 2: The 配置 section

**Files:** `src/index.html` (section `data-section="layout"` after 透明度: rows of `button[data-align]`, `button[data-distribute]`, spacing `button[data-space-dir]` ×2, `input#layout-gap` type number min 0 max 1000, `button#layout-apply`, icons as inline SVG like the html mock), `src/style.css`, create `src/editor/layoutTools.ts` (`installLayoutTools(editor)`: clicks → `editor.applyOps` with `within: state.editingGroupId`; toasts 「均等に並べる余白がありません」「間隔は 0〜1000 の数で入れてください」; remembers gap/direction via prefs), `src/editor/panel.ts` (show `layout` when `layoutTargets(...)` ≥ 2; distribute buttons disabled below 3), `src/editor/editor.ts` (state `layoutGap`, `layoutDirection`; prefs read/write), `src/app.ts` (install), `scripts/smoke/restore.cjs`.

- [ ] Step 1: smoke checks (section shown for 2 shapes, hidden for 1 and for one group; 左揃え makes lefts equal; 均等 equal gaps; 間隔 20 vertical; one undo; group kept together; no-room toast; gap remembered in prefs.json) → Step 2: run, fail → Step 3: implement → Step 4: `npm test`, smoke pass → Step 5: commit `feat: 配置 section in the style panel`.

### Task 3: Docs and checks

- [ ] README (使い方・MCP), architecture (layout.ts row, 5.16), MCP instructions; mcp-check, dist + check-package; commit `docs: layout tools`.
