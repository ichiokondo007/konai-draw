# Ledger — plan: docs/superpowers/plans/2026-12-01-asset-library.md
Task 1: complete (commit f64f117; npm test 252/252, smoke 320/320) — subagent, verified here.
Task 1: Ruling (implementer): hidden (dot) files and folders are left out of listing and search; edits capped (description 5000 chars, ≤ 200 tags of ≤ 100 chars); metadata files over 5 MB count as broken; names sorted with numbers in numeric order — cost if wrong: cosmetic.
Task 1: Ruling (implementer): src/core/library.ts imports nothing (the main typecheck has no DOM types) and defines its own LibraryMime kept equal to ImageMime by a test — cost if wrong: none.
Task 2: complete (commit 2af19c1; npm test 261/261, smoke 373/373, check-package 10/10) — subagent, verified here.
Task 2: Ruling (implementer): below ~1151px wide the drawer starts under the toolbar instead of beside it, so they never overlap — cost if wrong: the toolbar is not centred over the free area on narrow windows.
Task 2: Ruling (implementer): drag from the drawer uses pointer capture, not OS drag-and-drop (cards can't be dragged to other apps) — cost if wrong: none for placing on the canvas.
Task 2: Ruling (implementer): textarea counts as a text field for keyboard and clipboard handling (the edit dialog keeps its own Delete/copy/paste); tooltips wrap at 320px — cost if wrong: none.
Setup: Ruling: イラスト/ added to .gitignore so the owner's assets are never pushed to the public repo — cost if wrong: none.
Final review: 0 Critical, 3 Important (resource limits); no way found to read or write outside the root, no markup injection.
Final: fixed PNG/JPEG decompression bombs in the main process — pixel size read from the header first; > 16384 per side or > 100 MP refused as too-large; unreadable header refused as invalid — tests/imageHeader.test.ts and smoke (40000×40000 PNG) RED→GREEN
Final: fixed GIF/WebP/SVG thumbnails sent whole and kept by count — > 2 MB gets a placeholder (placing still allows 20 MB); renderer cache budgeted at 64 MB, LRU — unit cache tests and smoke (3 MB SVG) RED→GREEN
Final: fixed no limits on folder size or walk cost — listing capped (5000 images, 2000 folders, 50000 entries, truncated message), stats 16 at a time, search capped at 2000 folders with truncated, superseded searches abandoned in main, tag list cached per root — smoke (5001 files, 2001 folders, concurrent searches) RED→GREEN; suite 272/272, smoke 395/395
Final: Ruling (implementer): an unreadable image header returns invalid (placeholder 「表示できません」) rather than too-large — cost if wrong: wording only.
Final: minor (deferred): a race between the realpath check and the read lets someone with write access to the library folder swap in a symlink; a file growing after the size check is read whole
Final: minor (deferred): the thumbnail cache directory never shrinks
Final: minor (deferred): search does not toast about broken konai-library.json files (only opening the folder does)
Final: minor (deferred): a too-long description/tag shows the generic 「素材の場所が正しくありません」 error
Final: minor (deferred): file names containing \ or : are listed but can't be read or edited
Final: minor (deferred): saving konai-library.json resets its file permissions
Final: minor (deferred): an unreadable folder looks empty instead of showing an error
Final: minor (deferred): the narrow-window layout is recomputed only on window resize, not when the toolbar's width changes
Final: minor (deferred): text being typed near the right edge can be hidden under the drawer
Final: minor (deferred): a double-click on a card places two copies; closing the drawer mid-drag can leave the ghost image until release
Final: minor (deferred): src/editor/library.ts is 517 lines
