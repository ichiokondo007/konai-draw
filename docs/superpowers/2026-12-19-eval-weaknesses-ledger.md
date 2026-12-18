# 評価セットで見つかった弱点 1〜4 の修正 — ledger

Plan: docs/superpowers/plans/2026-12-19-eval-weaknesses.md · Spec: docs/superpowers/specs/2026-12-19-eval-weaknesses-design.md

## Tasks
- Before: feat/eval-set merged into the local main with --no-ff (8d45336; main had moved to e95052c "0.9.0", a version change only — no conflict). On main after the merge: npm test 720/720, build ok, mcp-check 28/28. This branch starts there.
- Task 1 (core/ops.ts): 8 new tests in tests/opsWording.test.ts, all seen failing first, then green; npm test 728/728. Two of my own expectations were wrong and were corrected (the path a diagram puts before an edge's refusal is `edges[0]:`; see Rulings for the frame).
- Task 2 (instructions, a tools test): 1 new test in tests/mcp.test.ts; npm test 729/729 (720 before); build ok; mcp-check 28/28; smoke 806/806. Commit b19d4d4. No dependency added.
- The round again: `2026-12-19-light-sonnet-2` (16 × 1, `sonnet` = claude-sonnet-5-5, the same CLI), compared with `2026-12-19-light-sonnet` in eval/results/2026-12-19-light-sonnet-2.md.

## The second light round against the first

One run of each: what differs may be chance as much as the change.

| | first | second |
|---|---|---|
| passed | 13/16 | 14/16 |
| apply_ops refused, all sessions | 10 | 5 |
| cost / time | 0.85 USD / 183 s | 0.86 USD / 186 s |

- **What the fix was for, moved:** `edit-unkeyed` (rename and recolour one box) took 6 apply_ops with 5 refused, now 1 with none (16 s → 5 s). `web3tier` 4 (2 refused) → 1 (0). None of the first round's ten refusals came back (no `labels` / `label` / `text` in set, no `style` as a word, no `points`).
- **New refusals (5):** `microservices` 3 — the model looked for how to write a dotted line: `style: {dash: …}`, `set: {dashed: …}`, then a made-up field to read the refusal; it ended with the right drawing. `large` 1 (`diagram` with no nodes), `annotated` 1 (an id that was not there). The dotted line is still not found at once.
- `from-mermaid` passed this time (no warning): the model moved things after the import. `large` still has its 9 warnings (the layout's limit).
- **`wiring` is not better, and by its numbers worse:** the 8 wires are again lines made by coordinates, tied to nothing, and this time the pins straddle their parts' edges (14 overlaps, 1 label too big). The line added to the instructions (use connect for every line between things) did not change it in this run. The dearest case again (0.11 USD, 40 s).

## Rulings
- Taken, not only hinted at: every one of the first round's refused wordings has one plain meaning, so it is accepted (the spec's table). What has none (`"labels.center"`, a table's `text`, a style word like "red") is refused with what to write.
- `text` or `label` on a shape is its middle text — the one a shape nearly always has; `labels` sets places by name and leaves the others.
- `points` on a line lets its ends go and makes it run straight through the points: a line tied to shapes takes its ends from them, so points and ties cannot both be kept. The instructions say so, and name reconnect.
- A frame made with `contains` used to drop a style that was no object without a word; it now reads the one-word style and refuses any other word like every other style does. (Found by the test for the word on a diagram's group.)
- The refusal of an unknown operation is checked against the `case` names in `applyOps` by reading the source in the test — crude, but it is the list that was forgotten once.
- mcp-check got no check of its own (the plan named it): the tools test goes through the same code, and mcp-check's worth is the transport.

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- The evaluation's model answers were not touched and still give their numbers (tests/evalCases.test.ts green): nothing that was accepted before changed its result.

## Deferred minors
- minor (deferred): wiring by pins. The model draws wires as free lines whatever the instructions say; a part with named pins to connect to would be a feature of its own.
- minor (deferred): the dotted line is still searched for (`strokeStyle` is in the instructions' Style line, far from where edges are described).
- minor (deferred): the full round (16 × 3) has still not been run; the two light rounds give no spread.
