# SDD ledger — plan: docs/superpowers/plans/2026-11-27-japanese-fonts.md
Setup: Ruling: work on branch feat/japanese-fonts in the main checkout, no separate worktree — same arrangement the user accepted for image import; master untouched — cost if wrong: none.
Setup: Ruling: no pause for plan review before executing — the user asked earlier to let implementation run through to the goal unattended — cost if wrong: the user reviews the plan after the fact.
Pre-flight: T1→T2 cssFont/measureText(3 args)/history.amend — consistent.
Pre-flight: T1+T2→T3 FONTS/isFontId, fixTextSizes/loadTextFonts/measure — consistent.
Task 1: complete (commits b9d7c05..12eabd1, tests: npm test → # duration_ms 102.645678)
Task 2: Ruling: the smoke check 'new text is in Yusei Magic' looks for a loaded Yusei Magic FontFace instead of document.fonts.check — check() returns true when no face matches, so the plan's check passed before any font existed — cost if wrong: none, stricter test.
Task 2: Ruling: fixTextSizes skips while a drag is in progress and runs when the drag ends — a drag rebuilds from the elements it started with, so amending mid-drag would be undone by the drag — cost if wrong: a box stays off until the drag ends.
Task 2: Ruling: README's outdated file-format example (version 1, no files/fontFamily) and missing image-insert shortcut updated alongside the license note — stale docs for features already shipped — cost if wrong: none.
Task 2: complete (commits 12eabd1..8da4ceb, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Task 3: complete (commits 8da4ceb..7fe9ca6, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Final: fixed re-measure amended unrecorded state into history (swallowed the drag's undo step, kept stale redo) — 'refitTexts re-measures texts and reports no change as null' and smoke 're-measuring keeps unrecorded changes out of the undo history' RED→GREEN, suite 61/61, smoke 47/47
Final: minor (deferred): PNG export computes bounds before waiting for fonts; text of a just-opened old file can be clipped
Final: minor (deferred): mixed selection highlights no font button when a shape comes first
Final: minor (deferred): every undo/redo loads fonts for every text and every loadingdone re-measures all texts — slow with thousands of texts
Final: minor (deferred): the text editor can start too narrow until the next keystroke when its font is not loaded yet
Final: minor (deferred): THIRD_PARTY_LICENSES.md says not to reuse the original font names, stricter than OFL-1.1 (no Reserved Font Names declared)
Final: minor (deferred): fonts load from ../node_modules; confirm the paths once a packaging config exists
