# SDD ledger — plan: docs/superpowers/plans/2026-11-29-connectors.md
Setup: Ruling: branch feat/connectors in the main checkout; one fresh subagent per task, verified here; owner approved through to push — cost if wrong: none.
Pre-flight: T1→T3 editor.select / setElements single path consumed by T3's binding hook — consistent. T2→T3 bindings.ts functions and Binding type — consistent.
Task 1: note — scripts/smoke.cjs writes state.selectedIds directly via __konaiDebug (lines ~102, ~309); Task 3 should switch those to select() once select() gains logic.
Task 1: complete (commits 09bf789..55a58c6, tests: npm test → # duration_ms 349.320646)
Task 2: Ruling (implementer): a 3+-point line bound at both ends aims each end at its neighbouring point (centre-to-centre only for 2-point lines) — follows the spec's 3-point rule — cost if wrong: none for app-drawn lines (always 2 points).
Task 2: Ruling (implementer): same-target-at-both-ends is also enforced in unbindMissing, not only parse — cost if wrong: none.
Task 2: Ruling (implementer): gap applied along the aiming ray; rounded rectangles use the sharp-corner outline; smallest-wins uses true area; on a tie the topmost wins — cost if wrong: cosmetic.
Task 2: Ruling (implementer): BIND_GAP 4 and BIND_TOLERANCE 8 are scene units; Task 3 divides tolerance by zoom — cost if wrong: none.
Task 2: Ruling (implementer): fixture connector points hand-rounded from updateBoundArrows output so later geometry tweaks don't churn the sample — cost if wrong: none.
Task 2: complete (commits 55a58c6..0dfd126, tests: npm test → # duration_ms 375.384474)
Task 3: Ruling (implementer): transform-unbinding via unbindUnmoved(elements, selectedIds) — a selected line/arrow drops each end bound to a shape that is not also selected — applied to every move/resize/rotate/nudge/group-scale result before setElements — cost if wrong: none.
Task 3: Ruling (implementer): existing smoke 'arrow turns by its angle' now turns an arrow together with a square (a lone arrow has no rotation handle); 'drawing restored' count 10→13 — cost if wrong: none.
Task 3: open risk (implementer): images are bindable with the interior counting, so annotation arrows drawn from inside a screenshot bind to it and jump to its edge — conflicts with the screenshot-annotation use case; to settle after final review.
Task 3: complete (commits 0dfd126..72af59e, tests: npm test → # duration_ms 377.245778)
Final review: 1 Critical — image/zone interiors bindable broke screenshot annotation (arrow into a screenshot snapped to its edge). Owner approved a spec change (2026-11-29).
Final: fixed annotation arrows into a screenshot or big frame snapped to its edge — big targets (shorter side > SMALL_TARGET=160) bind only within tolerance of the outline, small ones anywhere inside; Alt never binds — unit 'bindableAt: a big target binds only near its outline, a small one anywhere inside' RED→GREEN, smoke 'an arrow into the middle of a big frame stays free where it points' and 'holding Alt when letting go does not connect' (RED→GREEN), suite 146/146, smoke 140/140
Final: Ruling: the existing unit assertion 'frame interior binds the frame' changed to null plus a near-edge case — the owner's new rule — cost if wrong: none.
Final: Ruling: Alt is honoured on press, on every move and on release while drawing; for end-dot drags it is honoured on moves (a release-only Alt with no move does not unbind) — cost if wrong: an edge case needing one more tiny move.
Final: minor (deferred): an end inside the other end's device within a frame binds to nothing instead of the frame (excluded id dropped after smallest-wins)
Final: minor (deferred): dragging one end dot onto the other commits a zero-length line
Final: minor (deferred): lone lines lost 15° Shift snapping (rotation handle gone; end-dot drag has no Shift constraint)
Final: minor (deferred): only the end candidate is outlined while drawing, not the shape the start binds to
Final: minor (deferred): a near-zero-area shape always wins smallest-wins near it
