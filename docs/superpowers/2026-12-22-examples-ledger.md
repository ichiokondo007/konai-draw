# Examples (見本) — ledger

Plan: docs/superpowers/plans/2026-12-22-examples.md. Branch `feat/examples` from main ea3ba5d (980 tests).

| When | What | Result |
|---|---|---|
| 2026-12-22 | The design written; the plan; main's tests counted | 980 pass |
| 2026-12-22 | Stage 1: a line's end on a table's row (`Binding.row`, `fromRow` / `toRow`, `"table.words"`); the app drops an end by a table's left or right edge; `er` ties relations on rows, tables without columns are an overview | tests pass |
| 2026-12-22 | Stage 2: `fishbone`, `json`; five built-in examples more (ten in all), `how` in list_templates | tests pass |
| 2026-12-22 | Stage 3: `wireframe`, `manual` | tests pass |
| 2026-12-22 | Stage 4: `update set.icon`, slots `what:"icon"`; 型から作る… has eight tabs, each kind written line by line and read back | tests pass |
| 2026-12-22 | MCP texts (instructions + tool descriptions + schemas, `.superpowers/examples-shots/mcp-size.mjs`): main 24,220 characters, the branch 24,215. Added: a line each for fishbone, json, wireframe, manual; er's overview; fromRow / toRow; `icon` in update; `how`. Taken out for it: the Mermaid section's repeats, what the diagram section said twice, two parameter descriptions shortened | no longer |
| 2026-12-22 | Evaluation, sonnet, 0.6 USD a run (not raised: no run came near it; the dearest was 0.23). main = ea3ba5d's server through `eval/run.ts --server` | see below |
| 2026-12-22 | npm test 1014 (980 before); build; mcp-check 66 ok (the er check now asks for the rows a relation is tied to); smoke 1095 ok (the settings list expects the ten examples) | pass |

## The evaluation

Five new cases (fishbone, json, er-overview, manual, wireframe), three runs each:

| Case | main (ex-main-2) | branch (ex-branch-4, the final code) |
|---|---|---|
| fishbone | 1/3 | 3/3 |
| json | 3/3 | 3/3 |
| er-overview | 3/3 | 3/3 |
| manual | 3/3 | 3/3 |
| wireframe | 3/3 | 3/3 |
| runs passed | 13/15 | 15/15 |
| the kind used | 0/15 (there is none) | 15/15 |
| apply_ops a session | 3 | 1 |
| cost | 1.27 USD | 0.63 USD |
| time | 360 s | 115 s |

An earlier branch run before the last fixes (ex-branch-2): 15/15, 0.74 USD, 134 s. One run each first (ex-main-1 4/5, 0.38 USD; ex-branch-1 5/5, 0.22 USD).

The fourteen cases there were (mindmap, sequence, er, swimlane, web3tier, approval, from-mermaid, wiring, wiring-bus, from-template, template-pick, soft-look, highlight-area, icons):

| | main (ex-main-3, two runs each) | branch (ex-branch-3, two runs each, before the last fixes) | branch (ex-branch-5, one run each, the final code) |
|---|---|---|---|
| runs passed | 26/28 (from-mermaid 1/2, wiring-bus 1/2) | 27/28 (from-mermaid 1/2) | 14/14 |
| kinds and templates used where they fit | 12/12 | 12/12 | 6/6 |
| cost | 1.53 USD | 1.56 USD | 0.85 USD |

Nothing that passed on main fails on the branch; from-mermaid and wiring-bus are the two that waver on both. The whole evaluation cost about 7.2 USD.

What the pictures show beyond the numbers: main draws a fishbone as boxes and arrows (the check `minRails` 5 asks for the bones, which is why it fails there twice in three); main's wireframe, manual and JSON pictures pass but are boxes with words, where the branch draws screens with their parts, numbered steps with a caution, and tables of keys and values.

## Notes

- The measure changed: `expect.order` also takes a box that says the words (main draws a manual's steps as boxes; failing it for that would have been unfair to main). The fishbone case asks for `minRails` 5.
- What the evaluation's sessions wrote and were refused was taken into the operations rather than explained in the instructions: `key` for `id`, `keys` for `ids`, a column given as its name, a JSON's `name`, er's `nodesep` / `ranksep`.
- `a big list on a big drawing stays quick` (tests/ops.test.ts) measures time and fails when the machine is busy with something else (another project's tests ran beside these: 5.5–7.1 s against its 5 s; alone it takes 0.4 s, and main's code takes longer than the branch's). It was there before this work.
- Left for later: an er overview laid top-down warns when a relation skips a rank; a wireframe's arrows are made anew when the kind is given again (their ids change, their look is kept); the pick window does not change a picture slot (the MCP's fill does); a kind's memory is not part of undo, as before.
