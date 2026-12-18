# LLM 向けの評価セット — ledger

Plan: docs/superpowers/plans/2026-12-19-eval-set.md · Spec: docs/superpowers/specs/2026-12-19-eval-set-design.md

## Tasks
- Before anything: one small headless session to see the CLI's record and what it reports (2 tool calls, 4.5 s, 0.03 USD). The flags of the plan work; the built-in tools are switched off with `--tools ""`, the person's own settings and hooks with `--setting-sources project`.
- Task 1 (counting: eval/lib/metrics.ts, eval/lib/transcript.ts, `sceneWarnings` in core/ops.ts): 10 new tests in tests/evalMetrics.test.ts, seen failing first (no module), then green; npm test 701/701 (691 before). Commit 23d7eaa.
- Task 2 (16 cases with model answers, layer 1): 18 new tests in tests/evalCases.test.ts (the set's shape, one per case, the two known failures); npm test 719/719. Commit 425c7c4.
- Task 3 (run, score, report): the model answers replayed into a run of their own (`golden`) to see scoring and the page work; then two cases with the model (0.11 USD); then the light round.
- After the light round, counting links was made fairer (see Rulings) and the ER case was given the kind it asks for (a table); 1 new test; npm test 720/720. The light round was counted again from its kept drawings — no session was run again.
- Final: npm test 720/720 (691 before this branch; 29 new), build ok, mcp-check 28/28, smoke 806/806, dist + check-package 17/17. No dependency added.

## The light round (2026-12-19-light-sonnet: 16 cases × 1, model alias `sonnet` = claude-sonnet-5-5, CLI 2.1.332, konai-draw 425c7c4)

Numbers: eval/results/2026-12-19-light-sonnet.md (and .json). Pictures: .superpowers/eval-runs/2026-12-19-light-sonnet/summary.html (not in Git).

- **Cost and time, measured:** 0.85 USD and 183 s of sessions for the 16 (0.033–0.133 USD and 6–42 s each; median 0.05 USD). No session reached its cap (0.6 USD, 300 s). So a full round of 16 × 3 is about 2.5 USD and 10 minutes, as far as one round tells.
- **Passed: 13 of 16.** Warnings per drawing 0 (median); apply_ops per session 1 (median); 10 refusals in all.
- Not passed:
  - `wiring`: every part and pin is there and the picture reads well, but the 8 wires are arrows drawn by coordinates, tied to nothing (so they would not follow a part that is moved). 4 apply_ops, 42 s, the dearest case.
  - `from-mermaid`: everything is there; one warning — a line of the flow runs over the frame. The model answer (the same text through the `mermaid` operation) has that same warning: it is the layout's, not the model's.
  - `large`: all 25 boxes, 30 lines and 4 frames; 9 lines run over boxes they are not tied to. The model answer has the same 9: the layout's limit with lines between frames.
- Weak points seen (in the records and the pictures):
  1. **Changing a shape's text is hard to find.** 7 of the 10 refusals are `update` with `set.labels`, `set.label`, `set.text` or `set["labels.center"]` (in `edit-unkeyed` and `web3tier`); the way is the `label` operation with a `slot`, and one more refusal was `label` without `slot`. The edit of one box took 6 apply_ops, 5 of them refused.
  2. The refusal for an unknown operation lists the operations without `mermaid` (it is one), so that message misleads.
  3. An edge's `style` written as a word ("dashed") is refused (`edges[3]: style must be an object`); a `diagram` given the Mermaid text was refused once before `mermaid` was used.
  4. An arrow's `points` cannot be set by `update` (one refusal in `wiring`); wires are drawn as free arrows rather than tied to the parts' sides.
  5. The ER request ("表") was drawn as four boxes with lines of text, not as tables (shape 0/4); the picture is good, the table element was not used.
  6. The sequence-like request came out well by free placement (lifelines and arrows by coordinates; 10 loose lines by design).
- One round says little about spread: nothing here is a trend yet.

## Rulings
- The spec's two fixtures (tests/fixtures/mcp: wiring, docker) were left where they are and not made the model answers of cases 10 and 2: they name real products, and the cases were written anew with made-up content.
- Boxes are found by wording, the most particular first: a case lists "注文 DB" before "注文", "非公開" needs no care because a frame is only found round its members. An element is never given to two boxes.
- A link counts when lines lead from one box to the other at once, or through elements of the drawing's own that no box asked for has taken (a decision diamond the request did not name) — never through another box that was asked for, and never against an arrow's direction. A box is its element, what is grouped with it (its picture), what stands inside it (a part's pins), any other element of the same wording no box has taken (a second "終了"), and for a name written as a bare text beside an empty shape, that shape (within 48 px). The first count of the light round (11 of 16) had failed `cicd`, `approval` and `wiring` for these; `cicd` and `approval` were right drawings and now pass. `wiring` still does not: its wires are tied to nothing at all.
- Pass does not ask for shapes or frames (they are in the table): a request names them loosely and a person judges them better; it does ask for an edit to keep the old boxes' ids, change the right thing and leave the rest.
- Two model answers do not pass their own cases (`from-mermaid` 1 warning, `large` 9): they are the best the layout gives today for what the request says, and their numbers are written down as they are. tests/evalCases.test.ts says which two and how many.
- An edit's model answer names its target as "$target"; the replay puts the id in (ids are random in every replay).
- The request's first line names the file and nothing else; nothing tells the model to look with render (the server's own instructions do; every session did render at least once).
- Sessions run with the person's Claude Code login but without their settings: `--setting-sources project` (an empty folder), `--strict-mcp-config`, `--tools ""`, `--disable-slash-commands`, `--no-session-persistence`. The record still says 4 plugins are known to the CLI; no skill or command of theirs was in the session.
- `eval/` is typechecked with the tests (tsconfig.json) and named in check-package's list of what the package must not hold.
- The run's fingerprint of the MCP server is the hash of out/mcp.cjs (its instructions and its drawing code together), with the commit; the instructions alone are not exported.
- The date in a run's numbers is UTC (the light round says 2026-12-18 for a run made on the 19th in Japan); the run's name carries the day meant.

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- The link rules were loosened after seeing which cases failed. That is the dangerous direction for a yardstick, so each loosening has a test that also says what must still not count (through another asked-for box, backwards, a part with no wire), and the three pictures were looked at before deciding. A person should still look at the page for the cases that pass.

## Deferred minors
- minor (deferred): the full round (16 × 3) and a round with a higher model have not been run; the spread of each number is unknown.
- minor (deferred): no number for "dotted where asked", for a flow's direction, or for how even the spacing is; a person sees these on the page.
- minor (deferred): the page's ○△× by a person (review.json) is not built; the page only shows.
- minor (deferred): a session that leaves its drawing under another name is taken by "the newest .konai in the folder"; none did in the light round.
- minor (deferred): the weak points 1–4 above are findings, not fixed here (they change the MCP server's behaviour and its texts; the next round would measure them).
