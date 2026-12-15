# render に ID を重ねる — ledger

Plan: docs/superpowers/plans/2026-12-15-render-ids.md · Spec: docs/superpowers/specs/2026-12-15-render-ids-design.md

## Tasks
- Task 1 (core/idTags.ts: texts, places, table): 7 new tests; npm test green. Commit 14dce15.
- Task 2 (the export draws the tags; `--konai-ids`): 7 new smoke checks, seen failing first (3 of them: no tags, no margin, no tag list), then green.
- Task 3 (MCP `showIds`, the table, descriptions; docs): 2 new MCP tests, 1 new mcp-check check per way of starting, 1 new package check.
- Final: npm test 636/636 (627 before this branch; 9 new), smoke 752/752 (745 before; 7 new), mcp-check 20/20, build ok, dist + check-package 16/16.
- Sample pictures (not in Git): `.superpowers/render-ids-shots/` — `1-keys.png` (a diagram: every tag is a key), `2-ids.png` (made with create and connect: tags are the starts of ids; two boxes both say "Worker"), `3-crowded.png` (24 boxes, 31 lines, drawn at half size: tags stay 12 px), `3-crowded-region.png` (a region of it), each drawing's `.konai` and its table (`*.table.txt`).

## Rulings
- Tags are a quarter bigger (15 px text) on a picture drawn at 1.5 times its size or more — a small drawing is drawn at twice its size, where 12 px tags looked tiny beside the doubled text; the owner's test is whether an LLM reads the tag. The spec said 12 px everywhere. If wrong: tags on small drawings take a little more room.
- A tag also keeps off other elements' boxes when it can (not only off tags and labels), so it does not hide a neighbour's text — more places are tried before one that covers something.
- The table's columns are tab-separated `tag, use, type, text, group`, `use` being exactly what to write in operations (the key, else the whole id) — the spec's first sketch had `id` and `key` columns; one column to copy is harder to get wrong.
- The table is made in the MCP server from the file (`tools.idTable`), the picture's tags in the app; both take their texts from `tagTexts` over the whole drawing, so they cannot disagree. With a region both list only what meets it.
- Short ids are not accepted by operations (the spec says so): an id's start could come to name another element once more are added. The tool description, the server instructions and the line above the table all say to write the whole id from `use`.
- No leader styling, colours per kind, or options: a dot on the element, a hairline when the tag had to move away, the tag.

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- Final: fixed the smoke check reading pixels in a way that made the page warn (willReadFrequently) — the run's "no console errors" check RED→GREEN, smoke 752/752. (A fault of the test, not of the app.)

## Deferred minors
- Final: minor (deferred): in a crowded picture a line's tag may sit on another line (tags keep off tags, labels and boxes, not off lines).
- Final: minor (deferred): when every place of a tag is taken it is drawn at its first place, on top of what is there; the table still tells the elements apart.
- Final: minor (deferred): a key longer than 24 characters is cut in the tag; two such keys with the same first 23 characters show the same tag (the table has both whole).
- Final: minor (deferred): the tags' monospace font is the system's, so their width differs a little between machines (places are measured with the font actually used).
