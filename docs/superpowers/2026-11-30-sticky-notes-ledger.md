# Ledger — plan: docs/superpowers/plans/2026-11-30-sticky-notes.md
Task 1: complete (commits 2c5742f, 2bdce1d; npm test 173/173, smoke 161/161) — subagent, verified here.
Task 1: Ruling (implementer): spaces are dropped only where a line wraps (matching textarea pre-wrap); the date row is always reserved in the height — cost if wrong: cosmetic.
Task 1: Ruling (implementer): createNote and note helpers live in src/core/wrap.ts to avoid a circular import — cost if wrong: none.
Task 2: complete (commit 79ee42a; npm test 181/181, smoke 200/200, check-package 10/10) — subagent, verified here.
Task 2: Ruling (implementer): minHeight changes only on vertical (top/bottom/corner) resizes; side drags keep it — reviewer agreed — cost if wrong: none.
Task 2: Ruling (implementer): pasting a style onto notes only updates the next-note style; onto a mixed or shape selection it updates the shapes' next style — cost if wrong: a pasted note colour can become the next shape fill.
Task 2: Ruling (implementer): dragged notes are at least 48px each way; only N selects the note tool (spec names N only) — cost if wrong: none.
Final review: 0 Critical, 1 Important; 1 Minor re-graded Important.
Final: fixed the note editing box and the committed note wrapped differently (CJK closing punctuation, small kana, brackets, ASCII words with ' . /, hyphens, graphemes) — wrap.test cases and smoke 'Japanese sentence with 。 at the line end' RED→GREEN (box 3.08 lines vs note 2 → 3 vs 3); textarea gets line-break: strict
Final: fixed (re-graded Minor→Important: brainstorming places many notes, often zoomed out) a slightly moving tap at low zoom placed a tiny note — click vs drag now measured in screen pixels — notes.test and smoke at 50% zoom RED→GREEN, suite 192/192, smoke 204/204
Final: minor (deferred): ~0.1% of strings still wrap differently (e.g. "50%（2026", hyphen before digits after CJK, 、 before emoji)
Final: minor (deferred): the date overflows the narrowest (48px) notes
Final: minor (deferred): fixTextSizes amends history without updateBoundArrows, so recorded arrows lag a font-load re-measure until undo/redo puts them back
Final: minor (deferred): PNG export right after opening can use stale note heights; shadow fits EXPORT_PADDING with ~1px to spare
Final: minor (deferred): drawNote re-wraps every note on every frame (no cache)
Final: minor (deferred): editor.ts is 421 lines while architecture.md says modules are ≤ 400
Final: minor (deferred): pasting a note's style onto shapes makes the next shape yellow-filled
