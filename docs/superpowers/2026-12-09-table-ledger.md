# 表（TABLE）— 実装の記録

設計: docs/superpowers/specs/2026-12-09-table-design.md / 計画: docs/superpowers/plans/2026-12-09-table.md

検証（最終）: npm test 528/528、npm run smoke 703/703、npm run mcp-check 12/12、npm run dist + check-package 12/12。

```
Pre-flight: Tasks 2-5 consume table.ts interfaces from Task 1 (single source, names fixed in Task 1's block); no conflicts.
Task 1: Ruling: table tests were written before table.ts but first run after it existed (not watched failing as a unit) — they did fail at typecheck stage for the missing module; cost: a test that could never fail; reviewed assertions by hand.
Task 1: Ruling: fixture table added in Task 1 (plan: Task 2) — the existing "full elements cover every type" test needs it for a green suite — no cost.
Task 1: Ruling: text measuring ignores bold/italic (MeasureFn has no weight) — padding absorbs the few px; cost if wrong: bold text a little tight in its column.
Task 1: Ruling: cell text centred vertically in its row — reads like the owner's examples; cost: owner may want top.
Task 1: Ruling: file reader writes labelFont before labelSize (unlike shapes) — a made table carries its font first; byte round-trip of the sample.
Task 1: complete (commits 22f2766..b923ff8, tests: npm test → # duration_ms 2038.242207)
Task 2: Ruling: update width on a table scales its columns; height is refused (rows follow text) — a table's height is not free; cost: an agent must set widths instead.
Task 2: complete (commits b923ff8..d02f21a, tests: npm test → # duration_ms 2113.981115)
Task 3: Ruling: canvas paste splits on tabs only (parseDelimited(text, '\t')); multi-line text without tabs becomes a one-column table (design: 2 rows or 2 columns) — commas in prose must not split; cost: pasting plain multi-line text now makes a table, where before it did nothing.
Task 3: Ruling: toast after a pasted table says "元に戻すは Ctrl+Z" instead of an undo button — editor.toast takes text only; cost: one extra keystroke for the owner.
Task 3: Ruling: a column border (right edge included) wins over the frame's side handle on that edge; corner handles win over borders — dragging the right edge widens the last column, about what the side handle would do.
Task 3-5: Ruling: Tasks 3, 4 and 5 are committed together after one combined smoke run — the smoke takes ~8 min and the code was written in one pass; cost: coarser history.
Task 4: Ruling: cell rows in the panel (文字の寄せ・太さ・斜体) show the focus cell's effective look (a header cell shows bold); pressing 標準 on a header cell does not unbold it (header rule) — cost: owner may expect it to.
Task 4: Ruling: the table's labelSize row keeps 小14/中20/大28; the default 16 shows none pressed — cost: a little odd; owner can say.
Task 4: Ruling: a cell's background colour from the panel/palette is not the next shapes' background — colouring cells must not change the next rectangle.
Task 4: Ruling: an IME key ('Process') over a chosen cell starts editing without preventDefault so the composition reaches the text box — not testable headless; cost: first kana may be lost on some IMEs.
Task 4: Ruling: a refit of a turned table (font arrival) keeps its top-left, not its turned corner — cost: a turned table may shift slightly when fonts load.
Task 5: Ruling: data window cells are textareas; Enter moves down, Alt+Enter is a line break (Excel's), ↑↓ move rows; formats apply to the focused cell or a Shift+click range.
Task 3: complete (commits d02f21a..7071127, tests: npm test → # duration_ms 2132.569895)
Task 4: complete (commits d02f21a..7071127, tests: npm test → # duration_ms 2841.111573)
Task 5: complete (commits d02f21a..7071127, tests: npm test → # duration_ms 2878.063722)
Tasks 3-5: smoke 698/698 (npm run smoke, /tmp/claude-1000/smoke5.log)
Final review: Important 1-4, Minor 1-8, no Critical (opus reviewer).
Final: minor (deferred): data window format buttons fall back to one cell after the first press (focusin resets the anchor after render).
Final: minor (deferred): one Excel cell pasted into the data window keeps its trailing line break.
Final: minor (deferred): a turned table drifts while a column is dragged or a row grows (top-left kept, not the turned corner).
Final: minor (deferred): the fill tool's picture includes table lines, so a click inside a table over a rectangle fills the rectangle.
Final: minor (deferred): pasting only blank lines makes an empty table; an unclosed quote swallows the rest of a paste.
Final: minor (deferred): cell texts are re-wrapped every frame (slow for a 200×30 table during drags).
Final: minor (deferred): a click on another cell while typing only ends the typing (does not choose the clicked cell).
Final: minor (deferred): cut over empty cells adds a do-nothing undo step.
Final: Ruling: reviewer's declined items — inserting a row above a header makes the empty row the header (header = first row by design), arrows/Delete act on cells while cells are chosen (by design) — stand as designed; cost: owner may want the header to stay with its row.
Final: fixed Important 1 (data window passes keys/pastes to the canvas) — smoke 'Escape there still closes it' RED→GREEN (+ 'keys and pastes outside its cells do nothing'), suite 703/703
Final: fixed Important 2 (IME first letter raw) — chosen cell's waiting text box keeps focus; smoke 'its see-through text box waits with the focus' RED→GREEN, suite 703/703 (real IME not testable headless)
Final: fixed Important 3 (pasted style: no refit, stray fontFamily/cell fields) — unit 'a style pasted on a table...' RED→GREEN, smoke 'a pasted style with a bigger text size makes its rows taller', npm test 528/528
Final: fixed Important 4 (data window blank trailing row/column) — smoke 'a new table from the window leaves out the empty rows and columns' RED→GREEN, suite 703/703
Task 6: complete (commits 3885b60..5049841, tests: npm test → # duration_ms 2084.943387)
```
