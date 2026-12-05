# Ledger — konai-font (design: docs/superpowers/specs/2026-12-06-konai-font-design.md)
Ruling: the design doc was written after the implementation (the owner approved the design in conversation); no separate plan file — native, small surface.
Done: fonts.ts (konai-font first and default, families per font, fontStack/cssFont with Yusei Magic last, OLDER_FONT for files, readCurrentFont/introducesKonaiFont for prefs), parse fallback to Yusei Magic, prefs migration (konaiFont flag), Excalifont vendored with OFL.txt and unicode-range CSS, @fontsource/klee-one, font button + sample list (panel.ts with createContextMenu), check-package (Klee One, Excalifont files and loading), THIRD_PARTY_LICENSES, README, architecture; unit tests RED→GREEN.
Smoke: font steps moved to the list; a width check that relied on two fonts differing was changed to the new font's own measure (konai-font and ペン give 'てがき test' nearly the same width).
Verification: npm test 431/431, typecheck clean, smoke 598/598, check-package 10/10 (all five families load from the package).
Final review: 0 Critical, 1 Important.
Final: fixed the canvas was not redrawn when a font arrived without changing any box (Japanese konai-font text stayed in the fallback until the next redraw) — fixTextSizes always asks for a redraw — not testable in smoke (load timing); verified by reading and the full smoke run.
Final: fixed (minor) the font list could open off-screen (its own placement undid the menu's), focus returns to the canvas when it closes, the button shows the first selected text's or note's font (or the next note's with the note tool).
Final: minor (noted, by design): dashes, curly quotes and … in Japanese text come from Excalifont (its range, as Excalidraw's).
Verification after fixes: npm test 431/431, typecheck clean, smoke 598/598 (twice incl. before the fixes), check-package 10/10.
