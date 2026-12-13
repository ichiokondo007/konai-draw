# 表の色 — ledger

Plan: docs/superpowers/plans/2026-12-14-table-colors.md · Spec: docs/superpowers/specs/2026-12-14-table-colors-design.md

## Tasks
- Task 1 (model, drawing): a11c998, fixture 2d09717. npm test green.
- Task 2 (window): 7ce96c8. npm test green; smoke 9 new checks green.
- Final fixes: see below. npm test 540/540, smoke 732/732, mcp-check ok, dist + check-package ok.

## Rulings
- clearBodyFills takes no measure — fills never change sizes — none if wrong.
- Smoke checks for Task 2 were written after the window code, so their RED was not watched (the fix-pass checks were) — a check that could never fail would go unnoticed.
- 「セルに付けた色を消す」 is a checkbox, previewed and cancelled with the rest — none.
- 「好きな色」 is a native colour input, not colorPicker.ts (tied to the selection's style) — the OS dialog looks different.
- 見出しの文字 has no なし swatch — text in なし would vanish — none.
- A menu command (save, undo…) or the window closing first cancels the 表の色 window; an agent's operation gets "busy" while it is open — a user's save loses unkept preview colours (they were not kept yet).
- Final: Ruling (declined to judge): the palette one-click scheme leaves headerTextColor as it is — the spec keeps the palette unchanged — a white header text may stay on a light scheme.
- Final: Ruling (declined to judge): readTable accepts any string up to 64 as headerTextColor, as cell fills are read — none beyond a wrong colour drawn as black.
- Final: Ruling (declined to judge): no focus trap in the window; keys outside it are swallowed — Tab can leave the window.

## Final review fixes
- Final: fixed keys on the window's buttons reached the drawing (Delete, arrows, letters, cell typing, clipboard, standby box) — smoke "colors: keys on the window's buttons and agent operations leave the table alone" RED→GREEN, suite 732/732.
- Final: fixed an agent's ops and menu commands acting on preview state — same smoke check plus "colors: a menu command closes the window as 取り消し first" RED→GREEN.
- Final: fixed any pick re-filling every header cell with the first one's colour — test "a change to other colours leaves header cells coloured one by one as they are" RED→GREEN.
- Final: fixed header text turning transparent on a table without lines, and a stray headerTextColor on tables without a header — test "header text: shown as drawn on a table without lines; set only when picked" RED→GREEN.
- Final: fixed 決定 with no change marking the file changed (regraded Important: the spec says no change records nothing) — smoke "colors: 決定 with no change does not mark the file changed" RED→GREEN.

## Deferred minors
- Final: minor (deferred): an autosave already queued before the window opened can save the preview colours.
- Final: minor (deferred): each colour pick re-measures the whole table (slow only on very large tables while dragging in the colour dialog).
- Final: minor (deferred): the typing caret in a header cell uses the line colour, not the header text colour.
