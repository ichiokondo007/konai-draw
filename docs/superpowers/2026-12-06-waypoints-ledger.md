# Ledger — plan: docs/superpowers/plans/2026-12-06-waypoints.md
Task 1: complete — `corners` (sharp/round/smooth) replaces `roundElbows` (0.6.0 files and prefs: true reads round); linePath round/smooth for straight lines with waypoints; lineOutline for clicks on smooth lines; sample regenerated in its own commit; unit RED→GREEN — native.
Task 2: complete — waypointHandles / insertWaypoint / moveWaypoint / removeWaypoint in bindings.ts (angle folded in); unit RED→GREEN incl. the bound L (side out, top in).
Task 3: complete — waypoint dots, 'waypoint' pointer action (3 px before a middle becomes a turn), dblclick removal, 角 row とがり/まる/なめらか, 9 smoke checks, README, architecture.
Ruling (owner): smooth = pulled toward each turn (案B), so the corner point stays and まる/なめらか toggle on it.
Ruling: dragging a selected straight line by its middle now adds a turn (draw.io-like); one older smoke step grabs the arrow off its middle — cost if wrong: users must grab elsewhere to move a selected line.
Final review: 0 Critical, 2 Important.
Final: fixed a double click on a turn of a line not selected before deleted that turn — removal only for a line selected before the double click began — smoke check added after the fix (not seen red).
Final: fixed Shift+click on a selected line's middle no longer deselected — waypoints skipped with Shift — smoke check added after the fix.
Final: minor (deferred): a text under a turn of the selected line cannot be opened by double click (the turn is taken away first).
Final: minor (deferred): files saved now open in 0.6.0 with sharp elbows (`roundElbows` no longer written).
Final: minor (noted): a turn grabbed off-centre jumps to the pointer (as end dots do); a double click whose first click wobbles > 3 px makes two undo steps.
Verification: npm test 425/425, typecheck clean, smoke 586/586 twice, check-package 10/10.
