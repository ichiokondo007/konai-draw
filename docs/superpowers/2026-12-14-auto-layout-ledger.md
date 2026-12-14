# 自動レイアウト（Dagre） — ledger

Plan: docs/superpowers/plans/2026-12-14-auto-layout.md · Spec: docs/superpowers/specs/2026-12-14-auto-layout-design.md

## Tasks
- Task 1 (Dagre, flat layout of boxes): npm test 553/553 green, build ok.
- Task 2 (frames, innermost first): 9 new tests; npm test 562/562 green.
- Task 3 (lines: sides, ways round boxes, label room): 13 new tests; npm test green.
- Task 4 (layout operation, MCP): npm test 588/588 green; mcp-check green.
- Task 5 (自動 row in the 配置 section): 7 new smoke checks watched fail, then green; npm test 588/588, smoke 739/739.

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
- **Spec defect found and ruled (the owner should look at this one):** frames read only from where things stand cannot work for the use the feature is for — everything made at 0, 0, then one layout — because every box lies on every other (the finished scene put unrelated boxes inside the frame, and made a wide box the "frame" of the rest). Now: by default a layout takes as frames those made with `contains` earlier in the same list, each holding what it was put round; `frames: {frame: [ids]}` names them for frames made in an earlier call; `frames: 'auto'` reads them from places (the app's button uses this). Spec 4 and 5.2 rewritten — if wrong: an LLM that lays out, in a later call, a frame made earlier must pass `frames`, or the frame is treated as a plain box.
- Added after seeing the finished scene: boxes of one rank that are joined across a frame's edge to different things change places into the order of what they are joined to (only such boxes, and only when they are the same size across the flow), so their lines do not cross — the spec's chosen way A said such lines do not count for the order inside a frame; this softens it without Dagre's compound graphs. If wrong: an order Dagre chose for those boxes is overridden.
- `ids` that are all of one group (or the group's id alone) lay out inside it, as `align` does; the plan's Review Focus 4 wanted this refused — one rule for align and layout is easier to predict. A single ungrouped thing, or one shape with its lines, is refused.
- Identical boxes on top of each other give no overlap warning (an existing rule: one box holding the other is taken for a frame); the MCP test offsets its boxes to get the warnings it checks — existing behaviour, not changed here.
- The app's 自動 buttons pass `frames: 'auto'` (frames read from where things stand): a person's drawing is already placed — the spec's limit about an ungrouped icon on a box applies there.
