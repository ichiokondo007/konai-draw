# Ledger — plan: docs/superpowers/plans/2026-12-04-freeshape-ellipse.md
Task 1: complete (commit 284db99) — fitEllipse (weighted centre and axes, least-squares lengths, circle/level snapping), freeshapePath, ellipse in reform, roundCorners in the next style; unit RED→GREEN — native.
Task 2: complete (commits 284db99, 31ae057) — roundCorners field (not `rounded`, which most freeshapes carry as true unused), file reading, STYLE_SECTIONS, sample regenerated in its own commit.
Task 3: complete (commit 5073bdf) — rough.js path drawing, 楕円 button, 角 row for straight/orthogonal only, release and paste, 4 smoke checks, README, architecture.
Ruling: 角丸 (案1) built with 楕円 (案A): the owner asked about both and answered 案A; 角丸 was the recommended pairing — cost if wrong: an unused row for straight/orthogonal freeshapes (default とがり).
Task 3: fixed (found by smoke) a form that did not fit was relabelled by the style patch (a box asked to be 楕円 became 'ellipse' unchanged) — applyStyleTo reforms from the old form — unit RED→GREEN.
Final review: 0 Critical, 1 Important.
Final: fixed small circles let go past the start were refused as 楕円 (r 20–50, overshoot 10–19) — tail trimmed before the fit — unit RED→GREEN.
Final: fixed the 角 row depended on which shape was selected first — shown when any selected freeshape is straight or orthogonal.
Final: minor (deferred): duplicate consecutive points leave that corner sharp; a collinear middle point halves the rounding beside it.
Final: minor (deferred): a strongly rounded rectangle (r 60 on 300×150) is accepted as an ellipse.
Final: minor (noted, by design): clicks and the fill tool follow the polygon, not the drawn curve.
Verification: npm test 398/398, typecheck clean, smoke 554/554 twice, check-package 10/10.
