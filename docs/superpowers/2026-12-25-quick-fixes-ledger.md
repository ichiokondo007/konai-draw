# Quick fixes (すぐ直せる 5 件) — ledger

Plan: docs/superpowers/plans/2026-12-25-quick-fixes.md · Spec: docs/superpowers/specs/2026-12-25-quick-fixes-design.md. Branch `fix/quick-fixes` from main ca57886 (0.9.3 — the task named 7c606c5, 0.9.2; main had moved on by the label-size change and was pushed). Pushed for the CI (the owner allowed this branch); main not pushed.

| When | What | Result |
|---|---|---|
| 2026-12-25 | Before: npm test on main's code (ca57886) | 1161 pass. The CI on main: ci red on macOS three pushes in a row (7c606c5, 972aada, ca57886), one test each time |
| 2026-12-25 | The design (six sections), the plan | — |
| 2026-12-25 | 3 and 4, tests first (`tests/opsLineEnds.test.ts`, 9, all failing), then `core/ops.ts` | npm test 1170 pass. Changed with them: three cases' `keyShare` (the lines of `connect` have names now: 0.35–0.56 → 1), one number in `tests/evalMetrics.test.ts`, the refusal looked for in `tests/kindsMore.test.ts` |
| 2026-12-25 | 1 (the chat test by real paths), 2 (the menu item, the README, the smoke test's two checks) | npm test 1170 pass |
| 2026-12-25 | 5: chat-check in `ci.yml` on the three systems; checkout, setup-node, upload-artifact v4 → v7 (Node.js 24) | — |
| 2026-12-25 | The CI on the pushed branch (workflow_dispatch) | ci run 51623452867: Windows, Ubuntu, macOS green — unit tests, MCP check, chat check on each (the chat check had never run on Windows or macOS: it passed as it is); the package on Windows. smoke run 51623457049: Windows 1176 ok / 0 FAIL, Ubuntu 1176 / 0. The Node.js 20 note is gone |
| 2026-12-25 | The CI again on the last commit (docs only) | ci run 51630595180: macOS and Ubuntu green, Windows red in one unit test — `tests/chatSession.test.ts` "a stop ends the request…": `EBUSY … rmdir` of its temporary folder (the agent that ran in it was not gone yet 60 ms after the end). The test's, there since the chat came (it passed in the run before by luck of timing): the folder's removal is tried again for a second. ci run 51631932171 on that commit: Windows, Ubuntu, macOS green |
| 2026-12-25 | At the end, this branch, locally | npm test 1170 pass; build; mcp-check 74 ok / 0 FAIL; smoke 1176 ok / 0 FAIL; chat-check 41 ok / 0 FAIL. The MCP texts: `src/mcp` is untouched, so their length is main's |

## The evaluation (sonnet), before and after

Before: main's server (ca57886, the build kept apart, `--server`). After: this branch. `annotated`, `wiring`, `wiring-bus` twice each; then `wiring-bus` twice more on each side (see below).

| Case | Before | After |
|---|---|---|
| annotated ×2 | 2/2 pass; apply_ops 4.5, refused 0, 0.103 USD | 2/2 pass; apply_ops 3.0, refused 0, 0.068 USD |
| wiring ×2 | 2/2; apply_ops 4.5, refused 0.5, 0.102 USD | 2/2; apply_ops 3.5, refused 0, 0.097 USD |
| wiring-bus ×4 | 4/4; apply_ops 7.8, refused 0.75, 0.233 USD | 2/4; apply_ops 7.8, refused 0.5, 0.238 USD |
| all (8 sessions a side) | 8/8 pass; 4 refusals; 1.34 USD | 6/8 pass; 2 refusals; 1.28 USD |

Cost: 2.62 USD in all. Numbers: `eval/results/quick-fixes-before.json`, `-before-2.json`, `-after.json`, `-after-2.json`.

What the sessions' records say (read one by one):

- **The two refusals this change is for did not come up in the eight sessions before**: no `update` with a line's ends in `set`, and no guessed `from>to` that was refused (the two `from>to` names written were names the lines had, and were taken). So the numbers above do not measure them; the unit tests do. They were one refusal a round in the rounds of 12-19 and 12-20, over many more cases.
- **After, the new name was used once**: a session deleted six lines as `mcu.v>cv2`, `cv2>cv1`, … — lines it had made with `connect` without a key. Before, that call would have been refused.
- **The six refusals (four before, two after) are others**: a probe (`ports: "?"`, `{op:"help"}` — twice — , `help` beside connect) and `strokeColor` written beside `connect` (once on each side; it goes in `style`).
- **The two `wiring-bus` drawings that failed after** failed by what the model drew, not by a line's name or ends: in one it laid a bigger dot over each joint dot "to close a gap" (six `covered` warnings; it said so in its answer), in the other it drew the wires as lines with points instead of `connect` (three loose ends, two lines across a shape; one `connect` in the whole session). `wiring-bus` has varied like this before (the leftovers ledger: crossings 1.3 → 0, 18 warnings read → 7 between two rounds). Four drawings a side do not tell 4/4 from 2/4 apart; a round of all cases, when it is run, will.

## Deferred

- minor: `strokeColor` (a style field) written beside `connect` is refused — once on each side here. `update` takes style fields beside its own; `connect` could.
- minor: the model probes with `{op:"help"}` or `ports: "?"` to read the refusal's list (three refusals here). Nothing to mend in the server; it costs a call.
- The round of all cases × 3 (the list's item 30) would say whether `wiring-bus` moved.
- `docs/architecture.md`: the two places that said there is no CI are corrected; its sizes and test counts (the list's item 9) are as they were.
