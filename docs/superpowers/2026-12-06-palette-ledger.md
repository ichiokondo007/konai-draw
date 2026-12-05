# Ledger — plan: docs/superpowers/plans/2026-12-06-palette.md
Task 1: complete — core/palette.ts (Infographic Pastel data in lower-case hex, PaletteMode, paletteStyle, readPalettePrefs); unit RED→GREEN — native.
Task 2: complete — editor.applyStyles (each field through applyStyle, one commit), palette panel beside the style panel (fixed at left 250 so it never moves), toolbar button, prefs, 7 smoke checks, README, architecture.
Ruling: narrow-window toolbar buttons 38→36 px so the extra button fits a 700 px window (two older smoke checks updated to 36).
Ruling (owner): five ways to colour (1色 / 外枠 / カード / バッジ / アイコン); a click colours the selection and the next style.
Final review: 0 Critical, 2 Important.
Final: fixed the fill tool got nothing (1色 Lv1–3) or the dark line (sets) — it takes the clicked colour or a set's background (paletteColor) — unit RED→GREEN, smoke added.
Final: fixed the library drawer covered the palette in narrow windows — max-width by --drawer-width — smoke added.
Final: fixed (minor) pictures and blurs alone took a hidden line colour; focus back to the canvas after mode/toggle clicks; tooltip "Sky Blue Lv2 #B3E3FC"; mixed-selection one-undo smoke check.
Final: minor (deferred): the colour picker popover sits over the palette's first column (a click there only closes the popover, as with menus).
Final: minor (noted): at the 640 px minimum window width the top bars are still clipped a little (as before this branch).
Verification: npm test 430/430, typecheck clean, smoke 596/596 twice, check-package 10/10.
