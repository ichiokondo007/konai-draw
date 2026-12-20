# 開いているアプリへの即時反映（C-4）— ledger

Plan: docs/superpowers/plans/2026-12-20-live-sync.md · Spec: docs/superpowers/specs/2026-12-20-live-sync-design.md (the owner's decisions and conditions: §6, all twelve as recommended, 2026-12-20; what the implementation decided: §7)

Branch `feat/live-sync`, from main 1e40ee6. Not pushed, not merged.

## Tasks

- Before: npm test 928/928, mcp-check 61/61, smoke 1007 checks on main (1e40ee6). Fixed instructions 16,548 characters; wiring-bus 5/6.
- **Stage 1 — seen.**
  - `core/liveSync.ts` (`printOf`, `printsOf`, `mergeLive`, `changesBetween`); `main/liveWatch.ts` (the watch on the open drawing's file: its folder by `fs.watch`, and a look every second; the revision as the MCP server's); `editor/liveSync.ts` (`take`: the merge taken into the drawing — a wait while the person drags or types, one step of the history, lit, said, a pointer when out of sight, the whole drawing kept in view while the person only watches; `settle`: before saving); `main/main.ts`, `preload.ts`, `konai-api.ts` (`liveWatch`, `liveCheck`, `onLiveChange`); `editor/files.ts` (opening and saving arm the watch; saving looks at the file first); `editor/editor.ts` (`drawLive` at the end of every draw); `index.html`, `style.css`.
  - Tests first: tests/liveSync.test.ts (5), tests/liveWatch.test.ts (5, on real files). Smoke block `live sync, stage 1…` (22 checks: the file changed from outside as a server writes it — by a temporary file and a rename).
  - End of stage: npm test 938/938, build ok, mcp-check 61/61, smoke 1028 checks all ok.
- **Stage 2 — taking turns.**
  - `editor/liveSync.ts` (linked; saved by itself while linked; the mark and its two choices; a conflict given to the file's side; who wrote; `copyNames`); `main/liveState.ts` (`live.json`: the drawing open and what is selected; `live-agent.json`: what the server wrote); `mcp/tools.ts` (`describe`: `open`, `selected`, `userChanges`; `apply_ops`: held back once when the person's changes were not seen, then a note); `editor/contextMenu.ts` (AI に渡す名前をコピー).
  - Tests first: tests/liveState.test.ts (4). mcp-check +1 (open, selected, userChanges, the note, the server's own mark). Smoke block `live sync, stage 2…` (12 checks).
  - Eval: `Case.selected`, `Case.second` (a person's part between two requests of one conversation: `eval/lib/live.ts`; one `claude` process spoken to twice, so one MCP server for both), `Steps.selectedSaid` / `userChangesSaid`, `metrics.person`; cases `live-selected`, `live-user-change`, `live-conflict`.
- **Final:** npm test **945/945** (928 before), build ok, mcp-check **62/62** (61 before), smoke **1040 checks, all ok** (1007 before; the first full run of stage 2 failed two older checks that list the right-click menu's items — the new item was not in their lists; the lists were mended and the whole test run again). No dependency added (package.json and package-lock.json unchanged against main). The MCP wording is not changed (fixed instructions 16,548 characters; no tool's description touched).
- Samples (not in Git): `.superpowers/live-sync-shots/` — `drawn-00.png` … `drawn-20.png` (a drawing drawn from outside in five steps, the screen kept four times a second: what a person watching sees), `1-change-lit.png` (a change taken in: lit, said, the selection where it was), `1-conflict-kept.png`, `1-out-of-sight-pointer.png`, `2-linked-ai-change.png` (the mark つながっています, "AI が 1 個を足しました"), `2-conflict-offer.png` (AI の変更にする), `times-stage1.json`.

## The times (stage 1)

Measured in the smoke test, on this machine (often busy with other work), over three full runs: from the moment the file is written to the moment the drawing in the app has it; and how long the page is held while it takes the change in.

| drawing | written → on screen | the page held |
|---|---|---|
| small (8 elements) | 95–98 ms | 2–4 ms |
| large (2,050 boxes; 10 added) | 139–195 ms | 18–70 ms |
| 200 boxes and 20 pictures (10 MB file; one label changed) | 212–217 ms | 13–18 ms |

- The aim of the design was 300 ms to the screen and 50 ms held: the first is met in all three; the second in the small drawing and the one with pictures, and in the large one at its best (18 ms) but not at its worst (70 ms).
- No flicker: what did not change is the very object that was there (checked by identity in the smoke test), so nothing is prepared or drawn anew but what changed. The selection and the view are checked equal before and after.

## The rounds

Sonnet (claude-sonnet-5-5) through the Claude Code CLI; numbers in `eval/results/`.

| round | what | cost (USD) |
|---|---|---|
| `live-probe`, `live-probe2` | the three cases once, to try the harness (the first found that the end of the first answer was not recognised) | 0.08, 0.11 |
| `base-live` | the three cases three times on main (1e40ee6) | 0.39 |
| `live-1` | the three cases three times; wiring-bus six times; the seven kind and template cases, wiring and the four export cases once | 2.40 |
| | **in all (the cap was 6)** | **2.98** |

**Used:** what the server has to say reached the agent in **9/9** runs — `selected` in the three of `live-selected` (the agent called describe and read it), the person's changes in the six of the other two (by a change held back, a describe, or the note). No wording was added and none had to be mended.

**With against without** (three runs each):

| case | passed, with | passed, without | what happened without | apply_ops, with | without | cost per run, with | without |
|---|---|---|---|---|---|---|---|
| live-selected | 3/3 | 0/3 | the agent could not tell which box was selected, and asked | 1, 1, 1 | 0, 0, 0 | 0.031 | 0.028 |
| live-user-change | 3/3 | 0/3 | the box the person took away was back, and the one they moved was moved again (by 14, 75 px) — in all three runs | 3, 3, 3 (1 held back each) | 3, 3, 3 | 0.054 | 0.063 |
| live-conflict | 3/3 | 3/3 | the person's names stood (the agent only changed colours, by key) | 2, 3, 3 (0, 1, 1 held back) | 2, 2, 2 | 0.049 | 0.041 |

- `live-user-change` is the case that shows it: on main the agent's second change undid the person's work every time, without knowing it had. With the change held back once and the person's changes said, their work stood every time — at one more call, and less cost (the agent did not have to describe the drawing again).
- `live-conflict` passes either way; with the feature it costs one held-back call in two of three runs (+0.008 USD). The holding back is a price paid for the case above.
- `live-selected` fails on main by how the case is made (main has no way to say what is selected).

**The other cases** — the owner's condition:

| | this round | before |
|---|---|---|
| wiring-bus | **4/6** — below the 5/6 the owner set (apply_ops 7, 13, 12, 9, 7, 7; 0.24 USD a run) | 5/6 (`export-1`), 5/6 (`bus-check`) |
| wiring | 1/1 (3 apply_ops) | 1/1 |
| sequence, er, sequence-edit, swimlane, mindmap, from-template, template-pick | 7/7 passed, used 7/7; 1 apply_ops each but swimlane (2) | 7/7 |
| export-png, export-readme, export-update, export-part | 4/4 passed, export used 4/4 | 11/12 |

**wiring-bus at 4/6 — stopped and reported, as the owner ruled.** What the two failing runs left: a wire running over the title written on a shared-line bar (`line over text: … runs over the text of "3V3 共通線"`; the agent saw it, said so in its answer, and stopped). That warning has been in main since the bars were taken for rails (the work before the merge of the kinds), and nothing this branch changes is read by this case: the instructions and the tools' descriptions are the same to the character, `core/warnings.ts` and `core/ops.ts` are untouched (`git diff 1e40ee6 -- src/mcp/server.ts src/mcp/guide.ts src/core/warnings.ts src/core/ops.ts` is empty), and no change was held back in those sessions. So this is the case's own spread (5/6, 5/6, now 4/6 on the same wording) and not an effect of live sync — but it is below the line, and it is not explained away: see Rulings 1.

## Rulings

1. **wiring-bus: reported, not worked on.** The rule is to stop below 5/6. Stages 1 and 2 were both built by then (the round is the last thing of stage 2), so what stops is going further: no stage 3, no more runs. Three USD of the evaluation's six are left. Two things could be done with the owner's word: run wiring-bus six more times to see whether 4/6 is its spread (about 1.4 USD); and mend what the failing runs show — a wire over a rail's title — either by putting a bar's title at its end by default, or by not counting a wire over the title of a rail it crosses (the agent cannot lead a wire round a bar that spans the drawing).
2. **A change is held back once** when the person changed the drawing and the agent has not been told (spec §7): one more call after a person's edit, for not undoing their work unseen.
3. **The whole drawing stays in view while the person only watches** (spec §7): the design's "never move the view" would have let the drawing grow out of sight in the very case the feature is for.
4. **Stage 3 — what it should hold** (the reading asked for), in the order it would be felt:
   - **Added elements appearing one after another** (30 ms apart, lines after boxes): the pictures `drawn-*.png` show each step arriving whole and lit — clear, but abrupt; this is what would make it look drawn. Worth doing first.
   - **Fewer frames when much changes**: a `diagram` given again lays every box out anew, so a step that adds one box lights five ("4 個を足し、5 個を直しました"). Light only what was added or reworded, and let what merely moved slide to its place (a short move instead of a jump). This is the largest gap between what happened and what is shown.
   - **The wait made visible**: when a change waits because the person is typing, say so after a few seconds (the design had it; not built).
   - **Following, as a choice**: the view already follows until the person moves it; a switch to turn following back on.
   - **The large drawing's worst case** (70 ms held with 2,050 boxes): take the fingerprints of unchanged elements from the last merge instead of computing all of them each time.
   - Not for stage 3: the direct channel between the app and the server. Nothing in these rounds needed it — the file and the two small state files carried everything, at 0.1–0.2 s.

## Final review

- The whole diff read again against the design: one drawing file as the copy both sides share; the app takes in only the file it has open, and writes only where the person opened or saved; nothing is written without first looking at what the file holds; the server's wording is untouched.
- Security: only a path the user opened or saved through a dialog can be watched; a change is handed to the page only when it parses as a drawing; a drawing no longer open is not followed (checked); the state files hold paths and ids, in the app's own data folder; the server reads the app's line only for the file it was asked about.
- Not checked by a person's hand: the whole of the app's side was driven by the smoke test and looked at in the pictures. A session with a real Claude Code and the app open side by side is the check still owed: draw, move two boxes, ask for one more, select a box and say "this one".

## Deferred minors

- Windows and macOS are untried (`fs.watch` with the look every second is the same code on all three; the retry of a rename that Windows may refuse is not written).
- A text being typed when the file changes the same element: the person's stands as any other change of theirs; there is no word that a change is waiting.
- The app's line of the state file carries the selection, not the view.
- The person's part in the evaluation is a script that writes the file, not the app.
- The kinds a drawing holds are taken from the file as they are (a kind the person changed in the app and the agent changed in the file at once is the file's).

## wiring-bus again (2026-12-20, by the owner's word)

`2026-12-20-live-bus`, on this branch as it stood (d62db00), cap 1.5 USD: five runs made, **5/5 passed** (apply_ops 8, 7, 5, 10, 11; no warning left in any; 0.30, 0.27, 0.21, 0.35, 0.31 USD). The sixth was not run: the five had cost 1.43 USD and a sixth (0.2–0.35) would have passed the cap.

- With the six before: **9 of 11 passed** (4/6, then 5/5).
- The two that failed (both in the first six) each left one kind of warning: `line over text: <wire> runs over the text of <bar> "3V3 共通線"` (two of them in run 3) and the same over `"GND 共通線"` (one, in run 4) — a wire crossing a shared-line bar where its title is written. Nothing else was left in either.
- That warning is main's: it was written with the rule that takes a titled bar for a shared line (commit b32c01d, merged into main before this branch began), and `core/warnings.ts`, `core/ops.ts`, `mcp/server.ts` and `mcp/guide.ts` are the same in this branch as in main. On main the same case had the same kind of failure before (`trim-2-bus` run 2, re-read by the rule as it now stands: one `line over text` on "GND 共通線").
- Evaluation cost of the whole work: 2.98 + 1.43 = **4.41 USD** of 6.
