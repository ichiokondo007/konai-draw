# 形を増やす — ledger

Plan: docs/superpowers/plans/2026-12-15-more-shapes.md · Spec: docs/superpowers/specs/2026-12-15-more-shapes-design.md

## Tasks
- Task 1 (core/shapes.ts, the `shape` field in the file): 5 new tests; npm test 641/641.
- Task 2 (drawing, line ends, clicks, labels): 6 new tests; npm test 647/647.

## Rulings
- A line's gap from a shape is measured along the line (as for a diamond today), so on a slanted edge the end is a little nearer than 4 px, never inside — the plan's test asked for at least half the gap.
- `labelsFit` keeps the old test for every element (labels inside the outer box as drawn) and adds, for a shaped rectangle, the middle text inside the shape's text box — existing warnings stay as they were.
