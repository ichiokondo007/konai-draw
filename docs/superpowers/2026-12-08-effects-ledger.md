# Ledger — plan: docs/superpowers/plans/2026-12-08-effects.md
Task 1: complete — effect element, 10 kinds (core/effects.ts: parts as M/L/Q/C commands per box, SVG path, outline, hit), types, parse (unknown kind dropped), render (rough path per mark; fillable kinds take the background; !! dots ink), ops create/describe, MCP text, tool 'effect'; unit RED→GREEN — native.
Task 1 fixture: sample file gets a filled, turned heart (own commit).
Task 2: complete — 効果線 window (10 SVG-pictured buttons), click places the usual size centred, drag sizes (Shift: kind's ratio), panel/palette background only for fillable kinds; prefs effectsOpen/currentEffectKind.
Ruling: no toolbar button — the extra button pushed the toolbar off narrow windows (smoke: narrow window, drawer centring failed). Opened from the … menu (効果線を開く/閉じる) and K instead; spec updated.
Task 3: complete — floating windows (palette and 効果線) move by their bar, clamp in sight, double click resets, positions in prefs; toast made pointer-events none (it covered the bar).
Visual check: all ten rendered headless at 140×120; dots made firmer (roughness ≤ 0.4), scribble loosened.
Task 4: complete — README (効果線, 窓の移動, K, file format), architecture (rows, 5.17), MCP instructions.
Final review: 1 High, 1 Medium, 1 Low-medium, 2 Low, 2 nits — all fixed.
Final: fixed a plain click on a bar moved the window to (0,0) and saved it (and broke the double click) — moves only after 3 px; real click and real double click smoke checks.
Final: fixed a click with a little hand movement placed a 4×0 effect — under 6 screen px both ways is a click (effectIsClick, zoom-aware); unit test.
Final: fixed a drag stuck after the capture was lost — lostpointercapture / buttons 0 end it.
Final: fixed windows in their usual place not kept in sight (narrow windows, library drawer) — usual place clamped too, drawer taken out of the area, moved windows drop the usual max-width.
Final: fixed tool lock still selecting each placed effect; MCP presets now fill fillable effects; !! dots use the probe edge colour in the fill tool's picture.
Note: the smoke fill timing check (open region < 150 ms) measured 149–178 ms on this machine under load; main measured the same (146–205 ms) in a side-by-side run, so not a regression.
Verification: typecheck clean, npm test 515/515, smoke 664/664, mcp-check 12/12, dist + check-package 12/12.
