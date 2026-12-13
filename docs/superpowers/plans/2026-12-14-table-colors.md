# Table Colours Window Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A 「表の色」 window sets a table's header background, header text, body background, and body text and lines. The table background no longer shows round the header, and new tables start with no background.

**Architecture:**
- Pure helpers in `src/core/table.ts`:
  - `tableColors` reads the four colours.
  - `withTableColors` writes them.
  - `clearBodyFills` clears the body cells' own colours.
  - `bodyBox` gives the region the background is painted on.
  - `cellTextColor` gives the colour of a cell's text.
- `render/table.ts` uses them.
- A new editor module `src/editor/tableColors.ts` owns the window. It previews with `editor.setElements`, then commits once.

**Tech Stack:** TypeScript, Electron, rough.js, node --test, the headless smoke.

**Spec:** docs/superpowers/specs/2026-12-14-table-colors-design.md

## Global Constraints

- New field `headerTextColor?: string` on `TableElement`.
  - It is written only when it is set.
  - It is used for header cells' text. When it is missing, the header text uses `strokeColor`, through `labelColor`.
- The four colours:
  - `headerFill` is the fill of every header cell. Reading it takes the first header cell's fill, or `transparent`. Writing `transparent` removes the fills.
  - `headerText` is `headerTextColor`. Writing the same value as `strokeColor` removes the field.
  - `bodyFill` is `backgroundColor`.
  - `bodyText` is `strokeColor`.
- With a header, the background is painted only on `bodyBox`: below row 0 when there is a header row, right of column 0 when there is a header column. With neither, it is painted on the whole table. If the body box is empty, nothing is painted.
- A table with no header (neither row nor column): the window's two header rows are disabled, and the note reads 「見出しが「なし」の表です」.
- Window behaviour:
  - Each pick previews at once.
  - 「決定」 or Enter makes one undo step, and none when nothing changed.
  - 「取り消し」, Esc, or a click outside restores the table as it was when the window opened, with no undo step.
- 「セルに付けた色を消す」 clears `fill` on non-header cells. It is part of the same preview and commit.
- Each row offers:
  - なし (transparent),
  - the 8 palette hues × 5 levels from `PALETTE`,
  - 「好きな色」: a native `<input type="color">`. This is my call; it replaces reusing `colorPicker.ts`, which is tied to the selection's style.
- New tables placed in the editor get `backgroundColor: 'transparent'`, whatever the current style.
- MCP:
  - `create` and `update` accept `headerTextColor` (a colour, or null to remove it);
  - `describe` returns it when set.
- Openers:
  - the context menu item 「表の色…」, after 「データで編集…」;
  - a 「表の色…」 button in the panel's `tableHeader` section.
- Code rules:
  - no `any`, `@ts-ignore`, new `as`, `!` or `as const`;
  - editor modules import only `editor.ts`;
  - the fixture is regenerated in its own commit;
  - smoke runs headless only;
  - trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. The window is opened and cancelled after previews. The table is byte-identical to its state before opening, and the undo stack is unchanged (smoke).
2. The header row and the header column are both on, and the header fill is set. The corner cell and all header cells get it, and body cells are untouched (unit test).
3. The table is turned, and the body background box is painted. `bodyBox` is in unturned table space and the draw is clipped with the table, as the fills are today (unit test on `bodyBox`; visual check in the final render).
4. 「見出し」 is changed to なし after `headerTextColor` was set. The text then draws in `strokeColor`, and the field is kept in the file, harmless (unit test on `cellTextColor`).
5. 決定 is pressed with no change. No undo step is added (smoke).

---

### Task 1: Model and drawing

**Files:**
- `src/core/types.ts`
- `src/core/table.ts`
- `src/core/ops.ts`
- `src/mcp/server.ts` (help text)
- `src/render/table.ts`
- `tests/table.test.ts`
- the fixture, in its own commit

**Produces (`core/table.ts`):**
- `interface TableColors { headerFill: string; headerText: string; bodyFill: string; bodyText: string }`
- `tableColors(el: TableElement): TableColors`
- `withTableColors(el: TableElement, colors: TableColors, measure: MeasureFn): TableElement`
- `clearBodyFills(el: TableElement, measure: MeasureFn): TableElement`
- `bodyBox(el: TableElement): Box | null`
- `cellTextColor(el: TableElement, row: number, col: number): string`
- `readTable` keeps a valid `headerTextColor`.

- [ ] Step 1: write the failing tests.
  - `withTableColors` on a table with both header row and header column, with headerFill `#b3e3fc`: every cell of row 0 and column 0 has that fill, and cell (1,1) has none.
  - `tableColors` reads back what was set.
  - `bodyBox`:
    - header row only → y starts at `el.y + rowHeights[0]`;
    - both headers → x also starts at `el.x + columnWidths[0]`;
    - no header → the whole table;
    - a 1-row table with a header row → null.
  - `cellTextColor`:
    - header cell → `headerTextColor`;
    - body cell → `strokeColor`;
    - with `header: false` → `strokeColor`.
  - `clearBodyFills` clears (1,1) and keeps (0,1).
  - The file keeps `headerTextColor`, and a bad value is dropped.
  - Ops:
    - `update {headerTextColor: '#ffffff'}` sets it;
    - `null` removes it;
    - `describe` returns it.
- [ ] Step 2: run `npm test`. It should fail.
- [ ] Step 3: implement. In `render/table.ts`:
  - the background rectangle uses `bodyBox` when there is a header;
  - `drawCellTexts` sets `fillStyle` per cell from `cellTextColor`.

  Keep the `labelColor` behaviour for `transparent`.
- [ ] Step 4: run `npm test`. It should pass.
- [ ] Step 5: commit `feat: table header text colour, background under the body only`. Then regenerate the fixture with a `headerTextColor` and commit that separately.

### Task 2: The 「表の色」 window

**Files:**
- `src/editor/tableColors.ts` (new, `installTableColors(editor)`)
- `src/editor/editor.ts` (`openTableColors: (id: string) => void`, and install)
- `src/editor/contextMenu.ts`
- `src/editor/panel.ts`
- `src/index.html` (`#table-colors` dialog, rows `data-slot="headerFill|headerText|bodyFill|bodyText"`, `#table-colors-clear`, `#table-colors-cancel`, `#table-colors-ok`, `#table-colors-note`; panel button `#table-colors-open`)
- `src/style.css`
- `src/editor/table.ts` (`placeTable`: transparent background)
- `scripts/smoke/restore.cjs`

- [ ] Step 1: write the smoke checks.
  - The context menu on a lone table shows 「表の色…」, and it opens the window.
  - Clicking skyBlue level 2 in headerFill previews it: the header cells are filled on the canvas state, with no undo step yet.
  - bodyFill `#fff2ce` then 決定: `backgroundColor` is `#fff2ce`, the header cells are skyBlue, and exactly one undo step is added.
  - Open, pick, then Esc: the table is unchanged (Review Focus 1).
  - Open, then 決定 with no change: no undo step (Review Focus 5).
  - A table with no header: the header rows are disabled and the note shows.
  - 「セルに付けた色を消す」 with a body cell filled → after 決定 the fill is gone.
  - A table made from the size grid while the current style has a red background → `backgroundColor` is `transparent`.
  - The panel button 「表の色…」 opens the window.
- [ ] Step 2: run the smoke checks and see them fail.
- [ ] Step 3: implement.
  - Show the window beside the table, kept inside the window and off the table where there is room.
  - Mark each row's current colour (`aria-pressed`).
- [ ] Step 4: run `npm test` and the smoke.
- [ ] Step 5: commit `feat: table colours window`.

### Task 3: Docs, checks, review, merge

- [ ] Update the README (表の色) and architecture 5.18.
- [ ] Run `npm test`, smoke, mcp-check, and dist + check-package.
- [ ] Final review by a subagent, then fixes, then the ledger `docs/superpowers/2026-12-14-table-colors-ledger.md`, then merge to main and push.
