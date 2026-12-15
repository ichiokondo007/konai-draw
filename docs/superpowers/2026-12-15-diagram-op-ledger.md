# diagram 操作 — ledger

Plan: docs/superpowers/plans/2026-12-15-diagram-op.md · Spec: docs/superpowers/specs/2026-12-15-diagram-op-design.md

## Tasks
- Task 1 (key and the diagram's direction in the file): 5 new tests; npm test 594/594.
- Task 2 (keys in the operations, update set.shape): 6 new tests; npm test 600/600.

## Rulings
- The saved direction is `appState.diagramDirection` — the file's version stays 2, and `serialize(elements, appState, files)` and `parse` already carry appState everywhere — it sits beside view settings though it is about the drawing.
- Only `diagram` reads or writes the saved direction; the `layout` operation and the app's 自動 buttons do not — a `layout` of one frame's insides in another direction must not turn the whole drawing. If wrong: a drawing laid out with `layout` alone has no saved direction.
- A stored key may hold `>` (a line the diagram makes is named `from>to`); only a diagram's node and group keys may not — the plan's one rule for every key refused the lines' own keys. Spec 2 and the plan's constraint corrected.
