# Ledger — plan: docs/superpowers/plans/2026-12-04-brace-stroke-fill.md
Task 1: complete (commit ed84a81) — the fill tool stays picked (out of HANDS_BACK); unit RED→GREEN; smoke: stays the fill, Esc goes back — native.
Task 2: complete (commit ed84a81) — line なし for rectangle, diamond, ellipse, block arrow, freeshape (canDropStroke): swatch only when every target can drop its line; newElement/applyStyleTo/panel never give it to other kinds; the fill tool's picture draws such edges dark (probeOptions, penLine). Unit RED→GREEN; 4 smoke checks.
Task 3: complete (commits fa5d716, b400391, 1fc7998) — brace element (core/brace.ts), 6th in the shapes list, 向き row and currentBraceStyle in prefs, bindable box, hit and eraser on its line; sample regenerated in its own commit; 6 smoke checks; README, architecture.
Ruling: older smoke steps that relied on the fill tool handing back now press Esc first.
Final review: 0 Critical, 1 Important.
Final: fixed a text typed while the shapes' next line was なし was invisible until finished (and the panel showed なし for tools that draw black) — styleFor used by the text tool and the panel's tool context — unit RED→GREEN; smoke check added after the fix (not seen red).
Final: minor (deferred): flipping a brace by dragging a handle past the other side keeps its direction (as other box shapes do).
Final: minor (deferred): a brace's click-size check is in scene units (as a rectangle's), so a few-pixel drag at high zoom still makes one; a drag along one axis makes a straight line.
Final: minor (noted): a very faint なし shape's probe edge is drawn at its opacity (true of any faint line before).
Verification: npm test 408/408, typecheck clean, smoke 566/566 twice, check-package 10/10.
