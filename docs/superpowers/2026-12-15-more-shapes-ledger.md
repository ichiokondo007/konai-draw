# 形を増やす — ledger

Plan: docs/superpowers/plans/2026-12-15-more-shapes.md · Spec: docs/superpowers/specs/2026-12-15-more-shapes-design.md

## Tasks
- Task 1 (core/shapes.ts, the `shape` field in the file): 5 new tests; npm test 641/641.
- Task 2 (drawing, line ends, clicks, labels): 6 new tests; npm test 647/647.
- Task 3 (create, update, describe, warnings, layout frames, diagram, MCP text): 6 new tests; npm test 653/653; mcp-check green.
- Task 4 (the 形 row, smoke, samples, docs): 9 new smoke checks — the two about the row seen failing first (no row), then green.
- Final: npm test 653/653 (636 before this branch; 17 new: 4 in tests/shapes.test.ts, 6 in tests/shapeGeometry.test.ts, 1 in tests/scene.test.ts, 4 in tests/ops.test.ts, 2 in tests/diagram.test.ts), smoke 761/761 (752 before; 9 new), mcp-check 22/22 (1 new per way of starting), build ok, dist + check-package 16/16.
- Sample pictures (not in Git): `.superpowers/more-shapes-shots/` — `1-eight-shapes.png` (the eight, each with its name and a line into it), `2-architecture.png` and `3-flowchart.png` (one diagram operation each, no warnings), `4-panel-shape-row-rectangle.png` and `5-panel-shape-row-cylinder.png` (the 形 row before and after picking 円柱).
- After the owner's review (2026-12-16): the pill's small picture in the 形 row looked like the ellipse's. Each shape's picture box now comes from the catalogue too (`shapeIconBox`): the pill's is long and low (21 × 7 in the 24 × 24 view), so its straight top and bottom show. Test "the small pictures…" RED→GREEN; npm test 654/654. Picture: `.superpowers/more-shapes-shots/6-panel-pill-fixed.png` (and the row enlarged, `6-panel-pill-fixed-row.png`).

## Rulings
- A line's gap from a shape is measured along the line (as for a diamond today), so on a slanted edge the end is a little nearer than 4 px, never inside — the plan's test asked for at least half the gap.
- `labelsFit` keeps the old test for every element (labels inside the outer box as drawn) and adds, for a shaped rectangle, the middle text inside the shape's text box — existing warnings stay as they were.
- A shape made without a size starts at the catalogue's size and is made 15 % wider and 10 % taller (up to 12 times) until its labels fit — simple and it keeps the shape's proportions; a formula per shape would be eight more things to get wrong.
- The MCP instructions take the list of shapes and their meanings from `SHAPE_HELP` (built from the catalogue), so a shape added later is described to agents without editing the instructions.
- The 形 row's buttons, names and pictures are made at start-up from `SHAPE_CATALOG` and `shapeParts` (the picture is the shape itself drawn in a small box); `index.html` holds only the empty row — the owner's condition that the screen can be rebuilt without touching the shapes. No separate icon data exists to keep in step.
- The row shows when everything chosen is a box shape (rectangle, ellipse, diamond or one of the eight), not only when a rectangle is chosen — an ellipse or a cylinder must be changeable back; the owner's wording was "when a rectangle is chosen".
- No tool to draw a new shape from the toolbar, no shortcut: a rectangle is drawn, then given a shape (the spec's decision).
- `check-package` got no check of its own for shapes (the plan listed the file): shapes add no packaged file and no start-up path; the packaged MCP server's diagram check already runs the same code.
- The architecture sample at first had a line from API to the store running over the Worker box (both in one frame, laid out left to right): that is the layout's known limit for lines leaving a frame, not a fault of the shapes; the sample was changed to a drawing without it.

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- Final: fixed a smoke check's colour test (the palette's yellow has more blue than the test allowed) — the check RED→GREEN on the same app; a fault of the test.

## Deferred minors
- Final: minor (deferred): a person's and a cylinder's lines end at their boxes, not at the figure's head or the lid's curve (the spec's choice: their outlines are their boxes).
- Final: minor (deferred): a label wraps inside a shape's text box, so a parallelogram or trapezoid breaks a two-word label that a rectangle of the same size would hold on one line.
- Final: minor (deferred): `rounded` does nothing on the added shapes (the panel still shows the 角 row for them).
- Final: minor (deferred): side labels (top, corners) of the added shapes sit at the box's edges and can lie outside a slanted or round outline.
- Final: minor (deferred): the 形 row has no keyboard shortcuts and no tool to draw a shape directly.
