# SDD ledger — plan: docs/superpowers/plans/2026-11-28-rotation.md
Setup: Ruling: work on branch feat/object-rotation in worktree margate, cut from feat/rotation 0fb4fff (kokanee's draft + plan) — feat/rotation is checked out in kokanee; the coordinator stopped that worker — cost if wrong: none.
Setup: Ruling: native execution, no subagents — worker rules forbid helper agents; final review is a self-review — cost if wrong: weaker review.
Setup: Ruling: every type turns by angle (owner); plan revised in 6b7678e — lines keep their points — cost if wrong: none.
Pre-flight: T1→T2 rotatePoint/centerOf/outerBounds — consistent.
Pre-flight: T1,T2→T3 rotateElements/selectionFrame/snapAngle/normalizeAngle/unionOuterBounds/pickHandle/handlePositions/ROTATION_GAP — consistent.
Pre-flight: T2→T4 resizeRotated/scaleInGroup — consistent; T4 export uses unionOuterBounds from T1 — consistent.
Task 1: complete (commits 6b7678e..e4f24ad, tests: npm test → # duration_ms 191.198556)
Task 2: Ruling: ROTATION_GAP is 20 screen px, not the plan's 24 — the owner's answer says about 20px above the frame — cost if wrong: none.
Task 2: complete (commits e4f24ad..5bb7a60, tests: npm test → # duration_ms 186.44107)
Task 3: Ruling: smoke 'moving keeps the angle' drags from (430,190), not (430,220) — (430,220) is where the turned 's' resize handle sits, so the drag resized — cost if wrong: none.
Task 3: Ruling: smoke.cjs now catches a thrown error, prints FAIL and exits 1 — a crash used to end in the runner's timeout, where SIGTERM made Electron exit 0, so the RED run passed silently — cost if wrong: none.
Task 3: complete (commits 5bb7a60..e939693, tests: sh -c 'npm test >/dev/null && npm run smoke | grep -E "FAIL|PROBLEMS|no console errors"' → ok   no console errors)
Task 4: Ruling: RED was seen for rotated resize, turned editor and export; 'group resize keeps angles', 'group resize is one undo', 'duplicate and paste keep the angle', 'rotated shape saves and opens' passed before the change — regression guards — cost if wrong: those were never seen failing.
Task 4: Ruling: a single selected element always goes through resizeRotated (equal to the old path at angle 0, unit-tested); several go through scaleInGroup — one code path per case — cost if wrong: none.
Task 4: Ruling: added smoke 'the turned editor sits on the text' for the plan's 2px corner condition at zoom 1 and 1.5; seen RED with the turn removed — cost if wrong: none.
Task 4: complete (commits e939693..4677353, tests: sh -c 'npm test >/dev/null && npm run smoke > /tmp/claude-1000/-home-ichio-orca-workspaces-konai-draw-margate/be6558ba-8a25-4a4f-85db-82619fdb93ba/scratchpad/s.txt; r=$?; grep -E "FAIL|no console errors" /tmp/claude-1000/-home-ichio-orca-workspaces-konai-draw-margate/be6558ba-8a25-4a4f-85db-82619fdb93ba/scratchpad/s.txt; exit $r' → ok   no console errors)
Final review: self-review (no subagent tool — worker rules forbid helper agents)
Final: fixed a turned text jumped sideways when its width changed (editing, font change, fonts arriving): the unrotated top-left stayed put, so the turned box moved — unit 'a turned text that grows keeps its turned top-left corner', 'refitTexts can keep turned corners' RED→GREEN; smoke 'a turned text stays put when it grows' RED (old app.js) →GREEN; suite 108/108, smoke 116 ok, PROBLEMS []
Final: minor (deferred): stretching several elements unevenly when some are turned uses an approximation (each keeps its angle and right corners; exact only for even stretches) — by design in the spec
Final: minor (deferred): after a group turn the frame goes back to an upright box round all of them (by design); the group's turn is not remembered
Final: minor (deferred): the resize handles' cursors do not follow the angle (the app shows no resize cursors today)
Final: minor (deferred): a horizontal line's frame is flat (height 0), so its turned frame is a line with stacked handles — as before rotation
