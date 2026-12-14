# 自動レイアウト（Dagre） — ledger

Plan: docs/superpowers/plans/2026-12-14-auto-layout.md · Spec: docs/superpowers/specs/2026-12-14-auto-layout-design.md

## Tasks
- Task 1 (Dagre, flat layout of boxes): npm test 553/553 green, build ok.
- Task 2 (frames, innermost first): 9 new tests; npm test 562/562 green.
- Task 3 (lines: sides, ways round boxes, label room): 13 new tests; npm test green.

## Rulings
- Dagre is pinned to 3.1.4 (with @dagrejs/graphlib 4.0.8), not 3.1.5 — the owner's instruction (3.1.5 was three days old). 32 test graphs compared: 14 the same (all small ones), 18 differ in the order within ranks; written in the spec's chapter 2 — a later upgrade may place bigger drawings differently.
- Task 1 already holds the recursion for frames (a level inside a level) and the per-level relations, because the flat layout is one level of it; `layoutTree`, the title room and all line handling wait for Tasks 2 and 3 — Task 2's tests for laying out inside a frame may pass on their first run.
- Positions are the anchor plus whole numbers; a fractional anchor (a turned shape's outer box) stays fractional, so a second layout changes nothing — places are whole numbers only when the things laid out started on whole numbers.
- A frame's top label room is rounded up to whole px for what it holds (the frame itself keeps the exact `contains` box) — the frame's insides stay on whole px; none if wrong beyond half a px of room.
- Two targets with the same box are not each other's frame — neither could be told from the other.
- `autoLayout` itself puts the ends back on their shapes (`updateBoundArrows`) and hands back the old object for a line that comes out as it was — without it a second layout would make new line objects and record an undo step.
- The plan's test expected an elbow over two ranks to have 4 points; with both ends one above the other it is one upright stretch (2 points) and runs through the box between — this is the spec's stated limit for elbows (a warning tells), so the test pins 2.
- `throughPoints` in bindings.ts is exported for the ways — none.
- Added a case the plan did not name: boxes level with each other (same rank) are joined by the sides that face — the spec's 5.3 says so.
- A way inside a frame counts as what the frame holds (the frame is fitted round it); outermost, only the boxes say where the whole stands — a way may reach left of or above the given x, y.
