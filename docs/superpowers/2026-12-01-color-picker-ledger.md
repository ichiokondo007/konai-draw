# Ledger — plan: docs/superpowers/plans/2026-12-01-color-picker.md
Task 1: complete (commit ebd802d; npm test 281/281, smoke 427/427, check-package 10/10) — subagent, verified here.
Task 1: Ruling (implementer): transparent is not offered for note paper (notes are never transparent); colour swatches shrink 30→26px so five swatches, a divider and the current-colour button fit the panel — cost if wrong: cosmetic.
Task 1: Ruling (implementer): while the eyedropper is active, wheel and keys are ignored and a press off the canvas cancels it (spec: no other canvas action) — cost if wrong: one extra Esc.
Final review: 0 Critical, 3 Important; 1 Minor re-graded Important.
Final: fixed the eyedropper's follow label stopped appearing for the session after a press/Esc in the same frame as a move — followFrame reset — smoke (move+Esc in one call, then label visible) RED→GREEN
Final: fixed a custom note paper colour did not become the next note's paper (readNoteStyle accepted only five colours) — any valid hex now (transparent still refused); the pinned five-only unit test changed accordingly — smoke (custom paper → next note, survives restart) RED→GREEN
Final: fixed near-white/near-black colours (e.g. #fefffe, #010000 sampled from screenshots) gave vivid shades — saturation 0 when channel spread ≤ 0.06 or grey family — unit RED→GREEN
Final: fixed (re-graded Minor→Important: the owner types with a Japanese IME) full-width hex input rejected and Enter during composition committed — NFKC normalise + trim; Enter ignored while composing — unit and smoke RED→GREEN; suite 284/284, smoke 435/435
Final: Ruling (implementer): pasting a shape's style onto notes can now carry a shape's hex background over as the next paper colour (no-background still refused) — consequence of accepting any paper hex — cost if wrong: an unexpected next paper colour after a style paste.
Final: minor (deferred): the colour popup cannot be navigated with Tab (focus starts on the popup; Tab blocked outside the code box)
Final: minor (deferred): a double-click to pick lets the second press act (e.g. starts editing a text under the point)
Final: minor (deferred): the eyedropper probe grows by every blur's margin, even far away ones (slow with many strong blurs at high zoom/dpr)
Final: minor (deferred): with a transparent current colour the middle shade is labelled #ffffff（今の色）; unchecked colour strings from files show white shades
Final: minor (deferred): Ctrl+N from the native menu or Undo by mouse can leave the picker showing stale colours or the eyedropper on
Final: minor (deferred): in narrow windows with the drawer open the popup overlaps the style panel (or the drawer below ~200px free)
