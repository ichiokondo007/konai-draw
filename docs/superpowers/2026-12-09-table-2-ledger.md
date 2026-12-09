# 表の改善 — 実装の記録

設計: docs/superpowers/specs/2026-12-09-table-2-design.md / 計画: docs/superpowers/plans/2026-12-09-table-2.md

検証（最終）: npm test 533/533、npm run smoke 720/720、npm run mcp-check 12/12、npm run dist + check-package 12/12。

```
Pre-flight: Tasks 2-3 consume table.ts functions named in Task 1's Produces; no conflicts.
Task 1: Ruling: update height on a table now scales its rows (was refused) — rowMinHeights make it meaningful.
Task 1: complete (commits 3062e3f..010cce8, tests: npm test → # duration_ms 3834.426573)
Task 2-3: Ruling: the new smoke checks for Tasks 2 and 3 were written alongside the code and first run after it (not watched failing) — one 8-minute smoke for both; cost: a check that could not fail would go unseen (each was read against its assertion).
Task 2: Ruling: tabs sit outside the table (4 px gap, 16 px deep); the rotation handle wins at its spot above the top middle — cost: the tab under it is reached a little to the side.
Task 2: Ruling: a row border inside the table (within 5 px of a horizontal line) is dragged rather than choosing a cell there, as column borders already were.
Task 3: Ruling: the slider keeps the panel section name labelSize (old checks and visibility rules stay); texts and notes now show it too — the next text's default size is unchanged.
Task 3: Ruling: two older smoke expectations changed by design: a corner resize now scales rows; a note's panel now has the size slider.
Task 2: complete (commits 010cce8..0278341, tests: npm test → # duration_ms 3064.420758)
Task 3: complete (commits 010cce8..0278341, tests: npm test → # duration_ms 3758.384675)
Tasks 2-3: smoke 718/718 (/tmp/claude-1000/smoke7.log)
Final review: Important 2, Minor 6, no Critical (opus reviewer).
Final: minor (deferred): a palette click / panel background on a table mixed with other kinds colours the table's background (header-cell rule only when tables alone are selected).
Final: minor (deferred): 見出し buttons and a slider dragged back to its start add a do-nothing undo step.
Final: minor (deferred): Shift+click on a column tab after a row tab extends from anchor column 0.
Final: minor (deferred): dead default for the removed labelSize buttons in panel.ts.
Final: minor (deferred): shrinking a table from a corner saves small rowMinHeights below the text height (harmless).
Final: Ruling: README wording (corner resize; moving by the outline) corrected along with the fixes — it is documentation, and the owner reads it; cost: none.
Final: fixed Important 1 (bottom-middle handle grew only the last row) — smoke 'the bottom-middle handle makes every row taller' RED→GREEN (first attempts were off-screen; fixed the view), suite 720/720. Also: column borders now yield to every handle but the right side's.
Final: fixed Important 2 (tabs drawn over the rotation handle) — smoke 'the rotation handle's stem shows over the column tabs' RED (216) → GREEN (40), suite 720/720
Task 4: complete (commits 0278341..6e9a9f3, tests: npm test → # duration_ms 2916.656401)
```
