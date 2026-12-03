# Ledger — plan: docs/superpowers/plans/2026-12-04-freeshape.md
Task 1: complete (commits 8ec3e84, 3cc6938) — freeshape data, file checks, the regenerated file-format sample.
Task 2: complete (commit 6380549; npm test 374/374, smoke 540/540, check-package 10/10) — tool, drawing, hit testing, panel, connectors, fill owner.
Task 2: Ruling: pen smoothing shared as smoothPoints (output identical, reviewer checked); hatching made from the raw points and clipped to the smoothed outline — cost if wrong: cosmetic.
Final review: 0 Critical, 0 Important.
Final: Ruling: a freeshape with a background drawn round icons hid them — the new freeshape is put just below the lowest element whose turned box lies inside its box (on top when it encloses nothing) — unit RED→GREEN, smoke check added; npm test 375/375, smoke 541/541, check-package 10/10 (commit be5f17c)
Final: fixed stale "lists all four" comment in index.html (five shapes)
Final: Ruling: the stroke shows as an open pen line while drawing; the eraser hits the outline only; even-odd fill; older versions drop freeshapes (same as earlier new types) — kept as designed.
Final: minor (deferred): arrows connect to the freeshape's box, not its curve
Final: minor (deferred): hatch slivers can show at sharp concave corners
Final: minor (deferred): hit testing uses the raw points, the outline is the smoothed curve (a pixel or two apart)
Final: minor (deferred): a short straight drag of 4–20 screen px closes into a thin sliver
Final: minor (deferred): a bucket fill does not make a see-through freeshape clickable inside
Final: minor (deferred): only a freeshape just drawn is placed below what it encloses; moving one later does not reorder
