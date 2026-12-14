# 自動レイアウト（Dagre） — ledger

Plan: docs/superpowers/plans/2026-12-14-auto-layout.md · Spec: docs/superpowers/specs/2026-12-14-auto-layout-design.md

## Tasks
- Task 1 (Dagre, flat layout of boxes): npm test 553/553 green, build ok.

## Rulings
- Dagre is pinned to 3.1.4 (with @dagrejs/graphlib 4.0.8), not 3.1.5 — the owner's instruction (3.1.5 was three days old). 32 test graphs compared: 14 the same (all small ones), 18 differ in the order within ranks; written in the spec's chapter 2 — a later upgrade may place bigger drawings differently.
- Task 1 already holds the recursion for frames (a level inside a level) and the per-level relations, because the flat layout is one level of it; `layoutTree`, the title room and all line handling wait for Tasks 2 and 3 — Task 2's tests for laying out inside a frame may pass on their first run.
- Positions are the anchor plus whole numbers; a fractional anchor (a turned shape's outer box) stays fractional, so a second layout changes nothing — places are whole numbers only when the things laid out started on whole numbers.
