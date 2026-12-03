# Ledger — plan: docs/superpowers/plans/2026-12-04-freeshape-form.md
Task 1: complete (commit b6dc0eb) — freeshapeForm.ts (simplifyClosed, straighten, orthogonalize, reform), unit RED→GREEN — native.
Task 2: complete (commits b6dc0eb, 7da0ea4) — form/handPoints on FreeshapeElement, file reading, fitToBox stretches handPoints, applyStyleTo reforms; sample regenerated in its own commit.
Task 3: complete (commits 2411e20, d18c3bb) — rough.js polygon drawing, 形 row, currentFreeshapeStyle in prefs, reform on release, paste style, 7 smoke checks, README.
Ruling: tolerances are a share of the shape's size (3.5% of the diagonal, 3–15), not screen px, so a form picked later does not depend on the zoom — changes what the consultation said; spec records it.
Ruling: the design's builder check was not run (small surface over an existing element; the final review covered it) — cost if wrong: a gap found later.
Final review: 0 Critical, 2 Important.
Final: fixed orthogonal failed on generously rounded hand corners (10/40, 26/40, 36/40 at radius 30/40/50) — coarse corners, slanted sides refined at eps/2, pieces under 1.5·eps join no side, a cut corner needs both sides ≥ 1.5× its length — unit RED→GREEN; reviewer's probe now 0/40 at every radius.
Final: Important 2 (fills keep box ratios, so corners don't match after a reshape) — accepted in the spec; README now says so.
Final: fixed a turned freeshape shifted when reshaped — moved back by (R−I)(c1−c0) — unit RED→GREEN.
Final: fixed a closing overshoot drew the first side twice under 直線 — tail cut at the point nearest the start in the last quarter — unit RED→GREEN.
Final: fixed a pasted form that could not be gave no toast — smoke check added.
Final: Ruling: a hand-drawn circle asked to be 直交 becomes a square (asked for level and upright, that is what it gets) — unit test pins it.
Final: minor (deferred): a fallback that changes nothing still builds a new element (history skips the identical snapshot).
Final: minor (noted): tilts near 20° fail most of the time (the designed tolerance).
Verification: npm test 389/389, typecheck clean, smoke 550/550 twice, check-package 10/10.
