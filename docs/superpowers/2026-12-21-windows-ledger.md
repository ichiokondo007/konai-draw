# Windows（D-2）— ledger

Plan: docs/superpowers/plans/2026-12-21-windows.md · Spec: docs/superpowers/specs/2026-12-21-windows-design.md (the owner's decisions: §7, all ten as recommended, pushing the branch allowed, 2026-12-21; what the implementation decided: §8)

Branch `feat/windows`, from main 55336e5. Pushed for the CI; main not pushed, nothing merged on GitHub.

## Tasks

- Before: npm test 963/963, mcp-check 62/62, smoke 1084 checks on Linux (main 55336e5).
- Stage 0 (f836418): the CI (Windows, Linux, macOS), .gitattributes, check-package for the system it runs on, KONAI_APP_DATA. First run, on the code as it was: Windows and macOS each failed one unit test — "describe says that the drawing is open in the app…" (the path written two ways: RUNNER~1 on Windows, /var against /private/var on macOS) — as the design had it (C1).
- Stage 1 (f9d06ad): the work folder (`mcp/workDir.ts`), `samePath` and real paths, tidying that costs no result and the sweep (`mcp/scratch.ts`), the byte order mark, names Windows cannot hold. Tests first (tests/windows.test.ts). npm test 971/971, mcp-check 62/62.
- Stage 2 (2b2f512): `replaceFile` (ten places — the design said eleven: the app's own Save writes straight, and was left so); live sync's files matched by where they really are. npm test 973/973, mcp-check 62/62. The CI's checks made to run each though one before failed; the smoke test a workflow apart.
- What the next runs showed in the checks themselves (a983bee): mcp-check took its folder from a URL's path (C:\D:\…), check-package asked the archive with the wrong separators, the package step tried to publish; macOS's one failure was the check comparing an unreal path. macOS green from here.
- **Windows, the answer to A1**: `electron . --mcp` and the packaged `konai-draw.exe --mcp` gave no answer to `initialize` in 60 s; the server as Node.js passed all 26 checks, render and export too.
- Stage 3 (2454725): on Windows --mcp starts the same program as Node.js with out/mcp.cjs, input and output handed on. The packaged exe then answered, drew and rendered. (9c4c92a: the checks end a server by closing its input, and take folders away with patience — EBUSY on the folder a server had just stood in; check-package expected five tools of seven.) macOS: no Dock icon for --mcp and --konai-render (not seen on a Mac).
- **CI green on all three** (26418fd, and every commit after): Windows — unit tests 973/973, mcp-check 62 (node and electron --mcp), dist, check-package (the app starts, fonts load, konai-draw.exe --mcp answers, draws, renders); macOS — unit tests 973/973, mcp-check 62; Linux the same.
- The smoke workflow: the first runs failed at the test's own first drags on Linux and at layout checks on Windows — the page's size: the checks were written for 1280 × 772 (this machine's window of 1280 × 800 less a menu bar of 28 px); the CI's Linux gave 800 high, Windows 1264 wide. The harness now waits for the page and sets it to 1280 × 772. Results: Linux on the CI 1086 ok, 0 FAIL (19f2b38). Windows: at best 573 ok, 11 FAIL and a crash (without the page set); with the page set it stopped at the first typed text (12 ok) — so on Windows the page is left as it comes; not run to its end yet, allowed to fail.
- Linux here: npm test 973/973, mcp-check 62/62, smoke 1086 ok, 0 FAIL (19f2b38; two lines more than before: the page's size said in each step).
- The evaluation (`windows-bus`, sonnet, 1.16 USD of 1.5): **wiring-bus 2/6 — under the 5/6 asked for.** The four that failed had every box and line and left warnings standing (rail labels "3V3" / "GND" too big twice; overlaps once; a line over a text once). What the server says to a client is the same to the byte as main's (25,656 bytes of instructions and tool descriptions), the drawing code is untouched, the 36 model answers give the same numbers. Not explained; 0.34 USD left would not pay for six more. Reported, not hidden.
- wiring-bus against main (owner: "add money and compare with main"; 1.88 USD of 2): turn about on one machine, four pairs — main 3/4, the branch 2/4 (earlier 2/6: 4/10 in all). **Not 5/6.** The cause is not in the branch: 17 recorded sessions (151 tool calls) replayed against main's server and the branch's with the randomness fixed give answers the same to the byte; the same drawings render to the same PNG, tag table and describe; the instructions and tool descriptions are the same. Fisher's exact test, main 3/4 against the branch 4/10: p = 0.56. The warnings left in the failed runs (lines across shapes; rail labels) would be left by the old estimate as well. On the code since the width table, all runs together: 17 of 25 (68 %). Spec §8.6.
- CI at baf7209: ci green on Windows, Linux, macOS; smoke — Linux 1086 ok, 0 FAIL; Windows 576 ok, 10 FAIL (allowed to fail).

## Rulings

- W5 went to its second step on the CI's evidence, not on a guess.
- The app's own Save is left writing straight (not by rename): outside what was asked.
- The Windows smoke test stays allowed to fail (decision 4): it does not run to its end yet.
- wiring-bus below the bar is reported as it is; no rerun beyond the cap.

## Deferred / open

- wiring-bus 2/6: run again on main to tell chance from a change that came before this branch.
- The Windows smoke test to its end.
- By hand only (spec §3.3): Claude Code and Claude Desktop starting the server, a synced folder, the installer, a killed server leaving no child.
- macOS: the Dock line unseen; no package.

