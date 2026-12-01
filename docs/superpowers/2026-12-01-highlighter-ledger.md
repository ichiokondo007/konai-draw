# Ledger — plan: docs/superpowers/plans/2026-12-01-highlighter.md
Task 1: complete (commits 3b2456f, b539bad, fffe69b; npm test 301/301, smoke 467/467, check-package 10/10) — subagent, verified here.
Task 1: Ruling (implementer): a highlight's bounds reach half its width beyond its points (export padding, clicks, rubber band cover the visible band) — reviewer agreed — cost if wrong: none.
Task 1: Ruling (implementer): widths set from other panels or pasted styles snap to 8/16/28; Shift pressed/released without moving updates the preview — cost if wrong: none.
Task 1: Ruling (implementer): narrow-window toolbar gap 2px→1px so the extra button fits at 700px — cost if wrong: cosmetic.
Final review: 0 Critical, 2 Important.
Final: fixed a single highlight's selection frame ignored the band (zero height for a straight line), so pressing mid-band resized instead of moving — frame padded by half the width in the highlight's own frame; resize maps through the padding — unit and smoke RED→GREEN
Final: fixed pasting a highlight's style onto a shape gave it (and the saved next shape style) a 16/28 line width — widths map 8→1, 16→2, 28→4 (else nearest of 1/2/4) — unit and smoke RED→GREEN; suite 304/304, smoke 473/473
Final: Ruling (implementer): a flat straight highlight cannot be made taller with the bottom handle (no height in its points, width fixed) — cost if wrong: change the thickness with 細/中/太 instead.
Final: minor (deferred): butt ends are hit-tested as round, so clicks and the eraser catch ~20 units past a thick band's end
Final: minor (deferred): shrinking a group with highlights a lot lets the band stick out past the dragged frame
Final: minor (deferred): the hit area follows straight lines between points rather than the smoothed curve (same as the pen)
