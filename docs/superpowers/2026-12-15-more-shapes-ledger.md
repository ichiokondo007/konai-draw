# 形を増やす — ledger

Plan: docs/superpowers/plans/2026-12-15-more-shapes.md · Spec: docs/superpowers/specs/2026-12-15-more-shapes-design.md

## Tasks
- Task 1 (core/shapes.ts, the `shape` field in the file): 5 new tests; npm test 641/641.
- Task 2 (drawing, line ends, clicks, labels): 6 new tests; npm test 647/647.
- Task 3 (create, update, describe, warnings, layout frames, diagram, MCP text): 6 new tests; npm test 653/653; mcp-check green.

## Rulings
- A line's gap from a shape is measured along the line (as for a diamond today), so on a slanted edge the end is a little nearer than 4 px, never inside — the plan's test asked for at least half the gap.
- `labelsFit` keeps the old test for every element (labels inside the outer box as drawn) and adds, for a shaped rectangle, the middle text inside the shape's text box — existing warnings stay as they were.
- A shape made without a size starts at the catalogue's size and is made 15 % wider and 10 % taller (up to 12 times) until its labels fit — simple and it keeps the shape's proportions; a formula per shape would be eight more things to get wrong.
- The MCP instructions take the list of shapes and their meanings from `SHAPE_HELP` (built from the catalogue), so a shape added later is described to agents without editing the instructions.
