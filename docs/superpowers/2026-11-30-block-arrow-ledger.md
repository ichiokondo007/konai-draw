# Ledger — plan: docs/superpowers/plans/2026-11-30-block-arrow.md
Task 1+2: complete (commits e009bfc, 819a054, 7ffd90e; npm test 233/233, smoke 285/285, check-package 10/10) — subagent, verified here.
Task 2: Ruling (implementer): the yellow handles sit 16 screen px inside the frame and win presses within 7 px, kept clear of the frame and rotation handles — cost if wrong: on very small arrows the handles crowd the move area.
Task 2: Ruling (implementer): two heads are each drawn at most half the length; a saved headRatio above 0.5 is kept but drawn at 0.5 — cost if wrong: none.
Task 2: Ruling (implementer): existing smoke checks that clicked [data-tool=rectangle] now click #shape-button; the draw step's last edit is a block arrow picked from the list — cost if wrong: none.
Final review: 0 Critical, 1 Important.
Final: fixed a straight horizontal/vertical drag (the natural one-stroke gesture) made a flat, invisible arrow — under 12 screen px across, the arrow gets thickness min(40, 60% of its length) — unit 'a straight drag gets a default thickness so the arrow is visible' RED→GREEN, suite 234/234, smoke 285/285
Final: minor (deferred): on arrows under ~32 screen px the two yellow handles crowd or coincide (zoom in to work around)
Final: minor (deferred): Shift-click on a yellow handle adjusts instead of toggling the selection
Final: minor (deferred): pasting a block arrow's style sets the next block arrow's direction even when pasted onto other shapes
Final: minor (deferred): a long press released off the shapes button can swallow the next keyboard Enter/Space once; pointercancel doesn't stop the timer; long press untested
Final: minor (deferred): the shapes list doesn't mark the current shape (menuitemradio) or move focus into the list; Escape returns focus to the canvas
Final: minor (deferred): no hover cursor over the yellow handles
Final: minor (deferred): block arrows carry the unused rounded field
