# Ledger — plan: docs/superpowers/plans/2026-11-30-toolbar.md
Task 1: complete (commit 7c92b09; npm test 152/152, smoke 160/160, check-package 10/10) — implemented by a subagent, verified here.
Task 1: Ruling (implementer): with the lock on, a finished shape or text is not selected (the next drag must not grab it) — reviewer agreed — cost if wrong: one extra click to select.
Task 1: Ruling (implementer): with the hand tool, right-click shows the empty-canvas menu (the hand never picks) — cost if wrong: switch to the selection tool for the object menu.
Task 1: Ruling (implementer): inserting an image returns to the selection tool even with the lock on (an image is not a drawing tool) — cost if wrong: none.
Task 1: Ruling (implementer): Tool type and list moved to src/core/tools.ts; the context-menu CSS uses a shared .menu class; menu items take an optional tooltip — cost if wrong: none.
Final review: 0 Critical, 1 Important.
Final: fixed with the text tool locked, one click only finished the current text and a second was needed for the next — smoke 'with the lock on one click finishes a text and starts the next' RED→GREEN, suite 152/152, smoke 161/161
Final: minor (deferred): closing the … menu returns focus to the canvas, not the … button
Final: minor (deferred): keyboard users can't read why the grey menu items are grey (tooltip on hover only)
Final: minor (deferred): at 760px+ the toast touches the bigger toolbar (toast top 70px)
Final: minor (deferred): right-click with the hand tool clears an existing selection
Final: minor (deferred): the narrow-window rule has no code comment explaining the 760px threshold
