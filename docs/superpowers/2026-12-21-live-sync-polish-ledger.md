# 即時反映 段 3「気持ちよさ」— ledger

Plan: docs/superpowers/plans/2026-12-21-live-sync-polish.md · Spec: docs/superpowers/specs/2026-12-20-live-sync-design.md §8 (the owner's decisions: §8.9, all twelve as recommended, 2026-12-21; what the implementation decided: §8.10)

Branch `feat/live-sync-polish`, from main ee4d9c9. Not pushed, not merged.

## Tasks

- Before: npm test 945/945, mcp-check 62/62, smoke 1039 checks on main (ee4d9c9). Times of stage 1: a small drawing 95–98 ms to the screen, 2,050 boxes 139–195 ms (the page held 18–70 ms), 20 pictures 212–217 ms.
- 3-1 (983245d): what merely moved is neither lit nor counted (`movedOnly`, 4 px); a change that waits is said after 1.5 s, 今すぐ取り込む after 10 s. npm test 948/948, mcp-check 62/62, smoke 1046 ok and 1 FAIL — "fill: at 3× device pixels an open region is refused in under 150 ms" (172 ms): a timing check that fails when the machine is busy, nothing of this work; green in every later run. Times: small 96 ms to the screen (the page held 3.9 ms), 2,050 boxes 193 ms (68.8 ms), 20 pictures 215 ms (16.9 ms).
- 3-2 (911f635): added elements appear in turn (`revealPlan`; a show over the drawing — `editor.presentLive`); the tests' clock; 動き / 変更を順に見せる / 変更を追って視点を動かす in the settings. npm test 948/948, mcp-check 62/62, smoke 1058 ok, 0 FAIL. Times by the real clock: small 60 ms to the screen, frames 16.7 ms median (worst 16.8); 2,000 boxes 140 ms, frames 16.7 median, 33.3 at the 95th, worst 83.3 — with the motion off 139 ms, 16.7 / 33.3 / 100: the show costs nothing that can be measured.
- 3-3 (3d09daa): what merely moved slides (240 ms; `slideFrame` — only the moving elements, their lines and those lines' ends are led anew per frame). npm test 949/949, mcp-check 62/62, smoke 1068 ok, 0 FAIL. Times: small 95 ms, frames 16.7 / 16.8 / 16.8; 2,000 boxes 127 ms, 16.7 / 16.8 / 100; a slide of 150 boxes among the 2,000: 197 ms to the screen, frames 16.7 / 16.8 / 66.7.
- 3-4 (1479b4a, bbea8d6): the view after a change — watching, 追いかける (the mark's menu, an eye in the mark, kept in the preferences), off; the view slides 300 ms before the change is shown. npm test 949/949, mcp-check 62/62, smoke 1083 ok, 0 FAIL. Times: small 102 ms, frames 16.7 / 16.8 / 16.8; 2,000 boxes 211 ms (the page held 71 ms), 16.7 / 16.8 / 83.4; the view following across the 2,000 boxes: 204 ms, frames 16.7 / 33.4 / 83.3. Stage 1's own times in the same run: small 97 ms, 2,050 boxes 193 ms, 20 pictures 211 ms — as before stage 3.
  - One run of the stage-3 block alone, while the machine was busy (load 6.9), gave 1,248 ms for the 2,000 boxes; run again at once: 210 ms. The numbers above are from the full runs.
  - Found by the smoke test: two saves of the preferences close together could leave prefs.json unreadable (older than stage 3). Fixed (bbea8d6): one after another, written beside the file and put in place.
  - Found by looking at the picture: the eye beside the mark covered a toolbar button at 1,280 px. It now stands in the mark's dot's place (bbea8d6).

- At the end (848193a): npm test 949/949, mcp-check 62/62, smoke 1083 ok, 0 FAIL. The full run before it, on a busy machine (other sessions at work; it took twice as long), had 1082 ok and 1 FAIL — "live: while linked, the person's change is saved to the file by itself" (a wait of 5 s that ran out); the live blocks run again alone passed it, and showed two of this work's own checks leaning on a fixed 300 ms after a turn of the wheel — they now wait until the view has moved.

## The evaluation at the end (sonnet, 1.35 USD of 2; `eval/results/polish-final.json`)

- wiring-bus 6/6 (crossings 2, 0, 3, 0, 0, 0; warnings 0). Before: 5/6, pooled 9/11. Stage 3 does not touch the MCP server; this says only that nothing was lost.
- live-selected 1/1, live-user-change 1/1 (the person's changes stand), live-conflict 1/1 (stand).

## Rulings

- Decisions of the implementation: spec §8.10 (13 points). The lit edge's colour and length are as they were (point 11: the owner looks first).
- The 3 s of quiet after a touch holds for 追いかける only; watching keeps the whole drawing in sight as in stage 1.
- The sheet for the check by hand (§8.7) was put right for what was built: the buttons' names, the words shown, the seconds.

## Deferred / open

- A selected element that slides: its selection frame stands at the destination for the 240 ms.
- 見る goes there at once (no slide). An element that moved and was reworded changes at once.
- While the edge is lit (2.5 s) every frame is drawn again (since stage 1); 16.7 ms median at 2,000 boxes.
- Whether the paces feel right is for the owner's eyes (§8.7).
- Two timing checks fail now and then on a busy machine (fill at 3× in under 150 ms; "a big list on a big drawing stays quick"): not of this work.

## Samples

`.superpowers/live-sync-polish-shots/` (not in git): `3-1-change-waits.png`, `3-2-appearing-00…06.png` (every 50 ms of the clock), `3-2-settings-motion.png`, `3-3-sliding-00…05.png`, `3-4-following-00…11.png`, `3-4-following-menu.png`, `times-3-1…3-4.json`, `times-stage1.json`; and stage 1–2's pictures written by the same runs.

