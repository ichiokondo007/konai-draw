# diagram 操作 — ledger

Plan: docs/superpowers/plans/2026-12-15-diagram-op.md · Spec: docs/superpowers/specs/2026-12-15-diagram-op-design.md

## Tasks
- Task 1 (key and the diagram's direction in the file): 5 new tests; npm test 594/594.
- Task 2 (keys in the operations, update set.shape): 6 new tests; npm test 600/600.
- Task 3 (diagram makes a drawing): 10 new tests; npm test green.
- Task 4 (diagram changes a drawing) and Task 5 (layout keep): 14 new tests; npm test green.
- Task 6 (MCP, the app's saved direction, docs): 3 new MCP tests, 6 new smoke checks, 2 new mcp-check checks per way of starting, 1 new package check.
- Final: npm test 627/627 (589 before this branch; 38 new: 24 in tests/diagram.test.ts, 6 in tests/ops.test.ts, 4 in tests/scene.test.ts, 1 in tests/clipboard.test.ts, 3 in tests/mcp.test.ts), smoke 745/745 (739 before; 6 new), mcp-check 18/18, build ok, dist + check-package 15/15.
- Screenshots of the app (headless): `.superpowers/diagram-op-shots/` (not in Git) — `1-diagram-first-call.png` (one diagram, no coordinates) and `2-diagram-second-call.png` (a second diagram: two boxes and three lines added, one label and one shape changed, a frame given a fourth member, a new frame round the stores). Both with no warnings; all 19 keys of the first kept their ids.

## Rulings
- The saved direction is `appState.diagramDirection` — the file's version stays 2, and `serialize(elements, appState, files)` and `parse` already carry appState everywhere — it sits beside view settings though it is about the drawing.
- Only `diagram` reads or writes the saved direction; the `layout` operation and the app's 自動 buttons do not — a `layout` of one frame's insides in another direction must not turn the whole drawing. If wrong: a drawing laid out with `layout` alone has no saved direction.
- A stored key may hold `>` (a line the diagram makes is named `from>to`); only a diagram's node and group keys may not — the plan's one rule for every key refused the lines' own keys. Spec 2 and the plan's constraint corrected.
- `diagram.ts` does not return a list of operations with hints (the plan's `planDiagram`, `atLeast`, `centreIn`, `placeUnder`, `fitRound`); it is handed a host by the entry point and runs the ordinary operations through it one by one, reading the elements back between them (`applyDiagram(raw, host, saved)`). Sizes and places are only known once an element is made, so the hints would have been a second small language carried out by ops.ts — same operations, same result (a test pins a diagram equal, element for element, to the list written by hand).
- The create and change paths (plan Tasks 3 and 4) were written together in `applyDiagram`, since each node, edge and group is one "is it there?" branch; Task 4's tests were written after that code and so were not all seen failing first.
- A line's kind (arrow or line) cannot be changed by a diagram: it is refused with a message to delete the line and write the edge again — the spec does not name the case; changing kind in place would need a second kind-changing path for one rare use.
- With `keep`, a frame that is there only grows round its new members (it never shrinks) — a frame a person made roomier stays so.
- A box's picture is the image in the box's innermost group; a group left with the box alone (its picture deleted by hand) is taken apart before a picture is put in again.
- A keyed element that is no rectangle, ellipse or diamond (a table, a note, a picture) can be named as a node for its style, lines and place; `label`, `shape` and `icon` are refused for it.
- The MCP and editor wiring for the saved direction and for a diagram's icons was written before their tests (tests/mcp.test.ts and the smoke checks passed on their first run) — those checks were not seen failing.

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- No finding entered a fix pass.

## Deferred minors
- Final: minor (deferred): the app's undo puts the elements back but not the saved direction (the spec says so); it shows only at the next diagram that names no direction.
- Final: minor (deferred): in the app (not MCP) a diagram's `icon` is refused, as `create` of an image is: the app's entry point is given no picture library.
- Final: minor (deferred): a keyed box that holds other keyed boxes by where it stands is taken for their frame when a diagram does not name it (a big card with a small keyed box on it would be refitted round it).
- Final: minor (deferred): with `keep`, a new box is put under the first box it is joined to that was there before; with several joined boxes the others' lines may run across boxes (the warnings tell; a layout tidies).
- Final: minor (deferred): the smoke test checks that a duplicate has no key; that a pasted copy has none is checked in the unit tests only.
- Final: minor (deferred): a diagram that changes nothing but the direction's saved value (same places) does not mark the drawing changed in the app.
