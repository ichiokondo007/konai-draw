# Ledger — plan: docs/superpowers/plans/2026-12-05-connector-routes.md
Task 1: complete (commits after 1st docs commit) — route.ts (routePoints elbow/curve, linePath, bendHandle, bendAt, readLineStyle), LinearElement route/roundElbows/bend/startArrowhead, file reading, fixture elbow; unit RED→GREEN — native.
Task 1: Ruling: the sample was regenerated a second time together with a fix to the reading order of line fields (one commit, not its own) — cost if wrong: history only.
Task 2: complete — follow() lays elbows and curves out again on every setElements (bound or not; same object when unchanged); unit RED→GREEN (a test expectation corrected: a box moved far down turns the route upright, as designed).
Task 3: complete — rough path for round elbows and curves, heads at both ends (direction from the last section, size from the whole line), panel rows ルート/角/始点/終点, currentLineStyle in prefs, bend handle action, 14 smoke checks, README, architecture.
Ruling: smoke steps drawn right of x 300 (the style panel covers the left).
Final review: 0 Critical, 3 Important.
Final: fixed a bound elbow flipped level↔upright when it came loose — a route with a free end keeps the way it ran (wayOf) — unit RED→GREEN.
Final: fixed rotating only elbows/curves snapped back on release — commit when turned and anything changed — smoke check added after the fix (reviewer reproduced it with a script).
Final: fixed the bend handle vanished (and heads entered sideways) at bend 0 or 1 — bend kept within 0.05..0.95 — unit RED→GREEN.
Final: fixed the bend handle beat an end dot on short elbows — the end dot comes first.
Final: minor (deferred): two shapes with identical boxes draw a line through both; a rotate drag of an elbow previews re-laid out at angle 0 (may switch way past 45°).
Final: minor (by design): arrowheads are not a next style (the arrow tool ends with one, the line tool none).
Verification: npm test 419/419, typecheck clean, smoke 579/579 twice, check-package 10/10.
