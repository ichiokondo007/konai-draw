# Ledger — plan: docs/superpowers/plans/2026-12-06-labels.md
Task 1: complete — labels.ts (positions, labelPosAt, shapeLabelLayout, lineLabelLayout, labelColor, readers), LabelHolder on shapes/block arrows/freeshapes/images, line label fields, parse; unit RED→GREEN. Sample regenerated in its own commits (twice: the second puts the label fields where a file reads them back, so it round-trips byte for byte).
Task 2: complete — drawing (shape labels inside the rotation, line labels level at the middle, 'on' cuts the line with the background), label fonts loaded by loadTextFonts.
Task 3: complete — editing (EditTarget.label; text box on the drawn label, see-through, live preview; one undo step), double click (9 cells; inside unfilled shapes) and Enter, panel rows フォント / 文字の大きさ / ラベルの位置, 13 smoke checks, README, architecture.
Ruling: a line label's default size is 14 (小) so a 文字の大きさ button matches it (spec said 16; updated).
Ruling: a double click on a line now opens its label (also on a turn of an unselected line: left empty, nothing is recorded); the older waypoint smoke check blurs the editor after its double click.
Final review: 1 Critical, 3 Important.
Final: fixed (Critical) the shape and its texts vanished while a label was typed (skipId skipped the whole element) — smoke check RED ({mid:0}) → GREEN.
Final: fixed PNG export cut off line labels and side/corner labels past their shape — exportBounds adds labelBoxes (turned with the shape) — unit RED→GREEN.
Final: fixed a line label could not be opened by double-clicking its text — lineLabelAt by its box — smoke added after the fix.
Final: fixed a double click inside a small unfilled shape could open a frame's label — the smallest containing box, only when nothing else was hit.
Final: fixed (minor) an unchanged label differing only by trailing spaces recorded a step (now restored as recorded); a mixed line+shape selection showed the wrong default size.
Final: minor (noted): a click on a line label does not select the line (double click opens it); choosing a font for labels also sets the next text's font; 'on' cuts with the canvas background, not what is under it; a vertical block arrow's text turns with it; older versions drop labels on save (version 2 kept by rule).
Verification: npm test 440/440, typecheck clean, smoke 609/609.
