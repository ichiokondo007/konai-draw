# SDD ledger — plan: docs/superpowers/plans/2026-11-27-image-import.md
Setup: Ruling: work on branch feat/image-import in the main checkout, no separate worktree — the user asked for this branch explicitly; master stays untouched — cost if wrong: none, branch is isolated.
Pre-flight: T1→T2 isImageMime/pruneFiles/createImageElement — consistent.
Pre-flight: T1+T2→T3 serialize(elements, appState, files), parse().files, placementSize/placeImages/computeFileId/fitWithin — consistent.
Pre-flight: T3→T4 importImages(items, center), resizeBoxKeepAspect — consistent. T4 smoke expects 3 stored files (pasted 120x60 PNG, dropped 40x20 PNG, SVG) — consistent with T3 checks (10x10 paste while typing refused, broken image refused).
Task 1: complete (commits 78924a6..ea494c2, tests: npm test → # duration_ms 86.200251)
Task 2: complete (commits ea494c2..2286aee, tests: npm test → # duration_ms 87.319116)
Task 3: Ruling: image smoke checks in the restore step run right after 'undo with no history' instead of at the end — the eraser check's stroke crosses the pasted image and removed it — cost if wrong: none, same checks, earlier position.
Task 3: complete (commits 2286aee..b70fecf, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Task 4: Ruling: the smoke test's click to select the original dropped icon lands 2px inside its top-left corner, not 5px — copies sit 10px down-right and hit testing allows 6px of slack, so 5px hit a copy — cost if wrong: none, test-only.
Task 4: Ruling: Step 6's hand checks of the insert dialog and export-after-open are automated in the smoke test by stubbing dialog.showOpenDialog/showSaveDialog (the smoke test already stubbed showMessageBox) — cost if wrong: the real GTK/Windows dialog itself and a real OS clipboard paste are still untried by hand.
Task 4: Ruling: the export-after-open check stays although it also passes with the whenLoaded wait removed (pictures decode before the test can trigger export) — it still proves the exported PNG contains the picture; the wait is kept on reasoning, not on a failing test — cost if wrong: a regression removing the wait would go unnoticed on slow machines.
Task 4: complete (commits b70fecf..a72def2, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Final: fixed eraser swept across a screenshot erases it — 'eraser takes an image only by its edge, other elements as usual' RED→GREEN, suite 53/53
Final: fixed every autosave re-serialized and re-sent all picture data — smoke 'autosave keeps picture data out of the drawing file' RED→GREEN, suite 53/53, smoke 37/37
Final: minor (deferred): prototype-named fileIds ("constructor", "__proto__") in crafted files confuse the store and cleanFiles (console error / dropped entry)
Final: minor (deferred): re-importing a picture whose stored data failed to decode keeps showing the placeholder
Final: minor (deferred): menu insert silently skips files it could not read
Final: minor (deferred): a drop reads the whole file before the 20MB check
Final: minor (deferred): a paste that finishes during a drag can vanish from the canvas while history has it
Final: minor (deferred): a multi-selection of only images resizes freely from corners
Final: minor (deferred): several failed imports show only the last toast
Final: minor (deferred): export measures bounds before waiting for pictures; an edit during the wait can be clipped
Final: minor (deferred): the 'picture missing' placeholder is drawn into exported PNGs
Final: minor (deferred): an autosaved picture whose write failed is not retried in the same session
Final: Ruling: SVGs without width/height — whether Chromium reports 0 (200×200 fallback, may distort) or 300×150 — left as is, untested — cost if wrong: a viewBox-only icon may come in stretched; resize fixes it.
Final: Ruling: EXIF orientation of small JPEGs — not verified that sizing and drawing agree — cost if wrong: a phone photo could be drawn squashed into a rotated box.
Final: Ruling: macOS Cmd+V may not fire paste without an Edit-menu paste role — not addressed, Linux/Windows are the targets so far — cost if wrong: no clipboard paste on macOS.
Final: Ruling: clicking inside a hollow shape drawn over a screenshot selects the screenshot — existing hit-test behaviour, a lock feature is out of scope — cost if wrong: annotating needs care when selecting.
Final: Ruling: huge decoded bitmaps under 20MB (e.g. 30k×30k PNG) are not guarded — rare — cost if wrong: renderer memory exhaustion.
