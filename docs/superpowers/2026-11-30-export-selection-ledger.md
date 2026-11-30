# Ledger — plan: docs/superpowers/plans/2026-11-30-export-selection.md
Task 1: complete (commit 7dd2578; npm test 195/195, smoke 215/215, check-package 10/10) — subagent, verified here.
Task 1: Ruling (implementer): Electron 45 has no clipboard.writeImage/readImage (checked in electron.d.ts); copy-png validates and decodes the PNG, then writes it with clipboard.write([ClipboardItem image/png]) — cost if wrong: some Windows apps that only read bitmap formats may not paste it (untested on Windows).
Task 1: Ruling (implementer): export-png accepts a default name only if it is a plain file name ending in .png, ≤ 100 chars; otherwise 無題.png — cost if wrong: none.
Task 1: Ruling (implementer): a lone selected line/arrow has no frame, so empty space never counts as inside its selection — cost if wrong: none.
Final review: 0 Critical, 1 Important.
Final: fixed right-clicking inside the selection frame over an unselected element (a screenshot under annotations, a filled shape, a note) replaced the selection, so the PNG copied the wrong thing — inside the frame the selection is always kept and the menu acts on it — smoke 'right-click on an unselected element inside the selection frame keeps the selection' RED→GREEN, suite 195/195, smoke 216/216
Final: minor (deferred): copy-png decodes and re-encodes the PNG on the main thread (can freeze briefly at 8000px)
Final: minor (deferred): the right-click inside-frame area is the bare box, smaller than the drawn frame with its 4px gap and handles
Final: minor (deferred): saving the selection PNG has no try/catch or error toast (same as the full export)
Final: minor (deferred): copy with an empty selection returns silently (unreachable from the menu)
Final: open: pasting the copied PNG into Windows apps (Paint, Word, Slack) is untested — check on the Windows machine
