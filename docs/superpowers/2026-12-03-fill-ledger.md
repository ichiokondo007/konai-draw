# Ledger — plan: docs/superpowers/plans/2026-12-03-fill.md
Task 1: complete (commits 8c075c8, 5b43cdf; npm test 340/340, smoke 473/473) — subagent, verified here.
Task 1: Ruling (implementer): a multi-stroke loop drawn over a screenshot goes to the screenshot (its box contains the region; the smallest-containing rule comes before largest-overlap) — kept as the spec's rule — cost if wrong: such a fill follows the screenshot, not the strokes.
Task 1: Ruling (implementer): fill ids are unique per owner only; copies keep them — cost if wrong: none.
Task 2: complete (commit 481acff; npm test 350/350, check-package 10/10) — subagent, verified here.
Task 2: Ruling (implementer): fill colours 青 #4dabf7 (default), 赤 #ff8787, 緑 #69db7c, 黄 #ffd43b, 灰 #adb5bd; a click whose ratios would fall outside −4..5 is refused; an owner holding 64 fills refuses more; fill outline corners round by at most 2 units; export bounds include fills outside their owner — cost if wrong: cosmetic.
Task 2: Ruling (implementer): smoke per-step timeout raised 180→300 s (restore step now ~200 s) — cost if wrong: slower failure detection.
Task 2: Ruling: an intermittent smoke failure "Uncaught TypeError: undefined is not iterable" appeared once in 7 runs on this branch and not in 6 further runs; the reviewer found no cause in the code; smoke now records the source file:line of console errors so a recurrence can be located — cost if wrong: a rare page error remains unexplained.
Final review: 0 Critical, 4 Important.
Final: fixed flood fill could freeze high-dpr screens (0.6–3 s) — search picture capped at ~4 MP (probeScale), flood stops at the border — unit RED→GREEN; at dpr 3: fill 244→115–148 ms, refusal 219→62–67 ms
Final: fixed the eraser deleted a whole filled loop when passing through its colour — hitTest option skips fills for the eraser — unit and smoke RED→GREEN
Final: fixed rough shapes over a screenshot lost the fill to the screenshot (wobble poked the region outside the box) — containment margin stroke + roughness×3 + gap widths (+ extra for rough ellipses) — unit and smoke (zoom 2.5) RED→GREEN
Final: fixed dashed/dotted outlines could not be filled — the search picture draws outlines solid — smoke RED→GREEN; suite 354/354, smoke 520/520 twice
Final: minor (deferred): a click over a hidden lower fill recolours/removes it instead of filling what is visible
Final: minor (deferred): a hidden smaller owner under an opaque image can take a fill that is drawn beneath the image
Final: minor (deferred): Shift+click on an unfilled area adds a fill instead of doing nothing
Final: minor (deferred): the ratio-out-of-range refusal shows 「塗れる図形の中をクリックしてください」 instead of a specific message
Final: minor (deferred): enlarging a filled pen loop widens the gap between fill edge and line (stroke width doesn't scale)
Final: minor (deferred): duplicate fill ids from a file are not renumbered
Final: minor (deferred): hit testing a filled pen stroke checks fills before the cheap box test
Final: minor (deferred): traceRings allocates points for every speck loop before discarding them
