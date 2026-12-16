# Mermaid の取り込み — ledger

Plan: docs/superpowers/plans/2026-12-16-import-mermaid.md · Spec: docs/superpowers/specs/2026-12-16-import-mermaid-design.md

## Tasks
- Task 1 (core/mermaid.ts, `parseMermaid`): 9 new tests in tests/mermaid.test.ts, seen failing first (no module), then green; npm test 663/663. Commit 723cefd.
- Task 2 (the `mermaid` case in core/ops.ts, MCP instructions, mcp-check): 8 new tests in tests/mermaidOp.test.ts, 1 in tests/mcp.test.ts; npm test 672/672; mcp-check 28/28 (3 new per way of starting). Commit 8f20819.
- Task 3 (the window, the … menu item, smoke, check-package, docs, samples): 15 new smoke checks. The first run had one RED: "a second import stays where the diagram is" (see Rulings) — fixed in the window, then green.
- After Task 3, three small additions to the parser found by trying odd texts: a `%%` comment after a statement, a quoted text over several lines, and a link from a box to itself (left out with a note; before, the whole text was refused by the diagram with "edges[0]: from and to must be two different boxes"). Tests added inside the existing ones.
- Final: npm test 672/672 (654 before this branch; 18 new: 9 in tests/mermaid.test.ts, 8 in tests/mermaidOp.test.ts, 1 in tests/mcp.test.ts), smoke 776/776 (761 before; 15 new), mcp-check 28/28 (22 before; 3 new per way of starting), build ok, dist + check-package 17/17 (1 new).
- Sample pictures (not in Git): `.superpowers/import-mermaid-shots/` — `1-web-system.png` (a three-tier system: cloud, pill, frame, two coloured cylinders, a dotted line), `2-approval-flow.png` (an approval flow top to bottom: pill, parallelogram, diamonds, labelled branches), `3-window-with-text.png` (the paste window with a CI pipeline's text), `4-first-import.png` (that text taken in), `5-window-edited-text.png` and `6-second-import-differences-only.png` (the edited text taken in again: one label changed, two boxes and three lines added, everything else where it was with its id), `7-window-refused.png` (a sequence diagram refused in the window), `report.json` (warnings and counts of each).

## Rulings
- A node named in several subgraphs belongs to the one that ends first, and a node named at the top level first and then inside a subgraph is inside it — this is what Mermaid itself does. The plan said "the first subgraph it is named in" and my first tests had a node "named outside first" staying outside; both were wrong against Mermaid and were corrected before the parser was written.
- `mermaid` is the same `case` as `diagram` in `applyOps`: the text is read, its notes are kept, and the result goes through the very code a `diagram` goes through. No second way to make or lay out anything exists (a test compares the two element for element).
- Refusals from the parser have no "mermaid:" in them (`line 3: cannot read …`); `applyOps` puts "mermaid: " in front of every refusal of the operation, the diagram's own included (`mermaid: nodes[0]: t is a table`). Notes carry their "mermaid: line N: " themselves, since they go into the warnings as they are, before the layout's warnings.
- The direction is the text's unless the operation says `layout` (so `layout: "keep"` works for a text too). A text always has a direction (none written is top to bottom, as in Mermaid), so a second import in another direction lays the whole diagram out that way — the same as a second `diagram` that writes one.
- An empty subgraph is a plain box with the title as its text (a frame needs members); a subgraph's key from a title is the title with spaces as `_`.
- Colours: `#rgb`, `#rrggbb`, `#rrggbbaa` (the last two digits dropped), `rgb()` / `rgba()` and thirty basic names become `#rrggbb`; `fill:none` is a transparent background; anything else is left out with a note. A class used and never defined is a note, not a refusal.
- Round and crossed line ends (`--o`, `--x`) are drawn as arrows with a note; they must be followed by a space (`A --o B`), so that `A --only if --> B` is never read as a round end.
- The window passes `x`, `y` on every import: the visible part's top left (80 px in) for a drawing with no keyed box yet, and the keyed boxes' own top left corner after that. Without it a second import moved the whole diagram to 0, 0: the layout's default origin is the least x, y of the boxes, and a new box is made at 0, 0 before it is laid out. That is how `diagram` has behaved since it was made (over MCP a drawing usually starts at 0, 0, so it does not show); it was left as it is here — see Deferred minors.
- The window keeps the last text (it is not cleared on close): the usual next step is to change the text and take it in again.
- The window's refusals are shown as the operation says them, in English after 「取り込めませんでした:」, with the line number — the same words an LLM gets; they are not translated (the owner's rule: nothing for people beyond what was asked).
- `#mermaid-import` was added to the list of windows that keep their keys (`TABLE_WINDOWS` in editor.ts), so a letter typed in the box is not a tool shortcut and a paste goes into the box, not the drawing. The name of the constant was left.
- check-package got one check (the packaged MCP server reads a flowchart), since `core/mermaid.ts` is new code in `out/mcp.cjs`.
- The names "Mermaid", `flowchart`, `graph` are used as the name of the notation only (the menu item and the operation name are the owner's decision). No code, icon, wording or font of that product is used; the parser is written from the notation.

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- Final: fixed a smoke check of my own ("a second import stays where the diagram is" compared one box's place; the layout may move a box inside the diagram when a box is added, so the check now compares the diagram's top left corner) — RED→GREEN on the same app; a fault of the test. The RED before it, on the first run, was a real fault (the whole diagram moved to 0, 0) and was fixed in the window.
- Checked by reading the diff once more: the parser has no access to elements and no DOM; table lookups by a written name use `Object.hasOwn` (a shape called `constructor` is "no counterpart", not a crash); the text is capped at 20000 characters before any work; `src/editor/mermaidImport.ts` imports only editor.ts and core (tests/editorImports.test.ts green).

## Deferred minors
- minor (deferred): a `diagram` (and so a `mermaid`) that adds a box to a drawing whose diagram does not start at 0, 0 moves the whole diagram towards 0, 0 unless `x`, `y` are given. The window gives them; over MCP an LLM would have to. Fixing it belongs in `diagram` (take the origin from the boxes that were there before the new ones are made).
- minor (deferred): a first import wider than the window runs off its right edge (the view is not scrolled or zoomed to the new diagram).
- minor (deferred): the window's refusal texts are English.
- minor (deferred): not read, refused with the line: a label over several lines without quotes, `A e1@--> B` edge ids, `flowchart-elk`, a node text with unquoted `;` or nested brackets of the same kind (Mermaid refuses the last two as well).
- minor (deferred): Mermaid's own subgraph `direction`, link lengths (`---->`) and `linkStyle` colours have no effect: the layout decides.
