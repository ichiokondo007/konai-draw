# wiring-bus — ledger

Plan: docs/superpowers/plans/2026-12-21-wiring-bus.md · Spec: docs/superpowers/specs/2026-12-21-wiring-bus-design.md (the owner's decisions: §8, all nine as recommended, 2026-12-21; what the implementation decided: §9)

Branch `fix/wiring-bus`, from main 724ae9f. Not pushed, not merged.

## Tasks

- The look into it (92dbad7; 1.35 USD of 2): the spec's §1–7. A prototype of A, B, C run six times (`fix-bus-probe`, 6/6) and taken out again.
- Before: npm test 973/973, mcp-check 62/62, smoke 1086 ok / 0 FAIL on main (724ae9f). The instructions and the tools' list together: 25,105 bytes (sha 37ae66fa…).
- Tests first (7 new, all failing), then the code (41f1818): `isBar`; joints; `barDrop` in connect and reconnect; `label too big` and a wire over a bar's name say the operation. npm test 980/980.
- mcp-check (7f89934): two new checks × the two ways of starting the server — 66/66.
- Smoke on the fix: 1086 ok, 0 FAIL. The words of the server the same to the byte.
- Stored drawings, the server's warnings old against new (`cmpall.mjs`, every case): 556 drawings, 548 the same, 8 changed (wiring-bus, bar and dots), none from no warning to some. The 8 looked at as pictures: all read well.
- wiring-bus turn about, 12 pairs (`fix-main-1…12`, `fix-branch-1…12`; 0.6 USD a run; 5.14 USD): **main 9/12, the branch 10/12.** One worktree and one harness; only `out/mcp.cjs` changed between runs (main's: sha 22a4a0bfdb53; the branch's: ed62a6b23d29, built from 7f89934). Each side judged by its own warnings and counting.
  - main's three failures: dots on a bar twice, `label too big` once — all three of the kinds mended.
  - the branch's two: a wire over a text written beside the bar (#8); dots on a rail drawn as a LINE (#10).
  - `label too big` came up in 9 of the branch's 12 runs and was gone at the next step in all 9 (main: 6 runs; one ended on it).
  - apply_ops (median) 7.5 main, 8.5 branch; a run 0.18 / 0.22 USD: no fewer steps.
- The other cases on the branch (`fix-others`, 0.47 USD): wiring 3/3; sequence, sequence-edit, er, swimlane, mindmap, from-template, template-pick 1/1 each.
- Found while reading the failures: the evaluation's counting did not follow a wire over a joint (pins 3/9 for a drawing with no warning). Mended with a test first (`jointsOf` shared by the warnings and `eval/lib/metrics.ts`). After it the server says the same of all 590 stored drawings as the server that was evaluated (so the 24 runs stand); npm test 980/980, mcp-check 66/66.
- Stored drawings counted as the evaluation counts (`passAll.ts`; the 543 there before this evaluation, every case): 465 pass by main's counting, 473 by the branch's; none that passed fails. wiring-bus 76 → 84 of 99.
- At the end, on the last code (06d3d86): npm test 980/980, build, mcp-check 66/66, smoke 1086 ok / 0 FAIL.
- Evaluation in all: 5.61 USD of 7.
- Docs: the rule in two steps and 0.6 USD a run (architecture 7.1); joints, wires onto bars, warnings that say how (architecture 5.24.1, README); one paragraph in the Windows spec §8.6; the spec's §8 and §9.

## The conditions for merging (spec §8.5)

| | |
|---|---|
| the branch 10 of 12 or better | met — 10/12, just |
| not fewer than main | met — 10 against 9 |
| the kinds mended are not among the branch's failures | met to the letter; two near kinds are (see Open 1, 2) |
| no stored drawing that passed fails | met — 543 drawings |

Not merged: the owner's word is awaited.

## Rulings

1. The evaluation's counting was mended too (not in the design): without it a drawing with dots on a bar could have no warning and still not pass. It is the evaluation's code, not the product's, and changes no stored drawing from pass to fail.
2. The two near kinds of failure were read and reported, not mended: both are outside what the owner approved, and the evaluation's money is spent on the round that was asked for (1.39 USD left of 7 would not pay for another comparison).
3. main's server for the round was the file built from 724ae9f, put in this worktree's `out/` for main's runs — the owner's main checkout was not touched.

## Open

1. Dots on a rail drawn as a line (the branch's #10): the joints' rule knows bars only. Widening it to lines is small.
2. A wire over a text element (the branch's #8): the warning names no free place. More of these may come, since `label too big` now says to write the name beside the bar.
3. Steps and cost did not fall; wires straight onto a bar were used in 3 of 12 runs.
4. 10/12 is on the line, and 10 against 9 is within chance. What speaks for the mend is the 8 stored drawings, main's three failures all being of the mended kinds, and `label too big` gone at the next step 9 times of 9.
