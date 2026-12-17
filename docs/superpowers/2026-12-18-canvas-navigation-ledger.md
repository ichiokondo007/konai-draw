# キャンバスのナビゲーション（全体表示・ミニマップ）— ledger

Plan: docs/superpowers/plans/2026-12-18-canvas-navigation.md · Spec: docs/superpowers/specs/2026-12-16-canvas-navigation-design.md

## Tasks
- Task 1 (core/navigation.ts; the PNG export's box moved there and shared): 16 new tests in tests/navigation.test.ts, seen failing first (no module), then green; npm test 691/691 (675 before). Commit ad47faa.
- Tasks 2 and 3 (the 全体を表示 button and Shift+1, the import window's own fit, the small map): 30 new smoke checks (`nav:` 10, `map:` 18, the import 2). First run: 3 RED, all three faults of my checks' scenes (see Final review); second run: 1 RED, again the check's; third run green.
- Task 4 (README, architecture 5.23, samples, timing).
- Final: npm test 691/691, build ok, mcp-check 28/28, smoke 806/806 (776 before), dist + check-package 17/17. No dependency added (package.json and package-lock.json unchanged).
- Sample pictures (not in Git): `.superpowers/canvas-navigation-shots/` — `1-before-fit.png` / `2-after-fit.png` (a diagram and a far note, the view elsewhere; then the whole drawing), `3-minimap-closed.png` / `4-minimap-open.png`, `5-before-map-click.png` / `6-after-map-click.png` (a click on the map on the load balancer), `7-frame-dragged-held.png` / `8-frame-dragged-released.png` (the frame dragged up and left; on release the map is worked out again), `9-wide-import-window.png` / `10-wide-import-shown-whole.png` (a 14-step flowchart taken in at 100 % and shown whole at 39 %), `11-too-big-for-10-percent.png` (the message), `report.json` (the views after each step), `timing.json`.

## The owner's acceptance tests (spec ch. 8)

unit = tests/navigation.test.ts · smoke = scripts/smoke/restore.cjs (the check's first words in quotes)

| ID | Where | Result |
|---|---|---|
| T-01 | smoke "nav: 全体を表示 from a far, empty place…" | pass |
| T-02 | unit "sceneBounds: everything drawn, at positive and negative places", the worked example; smoke as T-01 | pass |
| T-03 | unit "fitView: tall and wide drawings keep their proportions…" | pass |
| T-04 | unit "sceneBounds covers a turned shape, an arrowhead, a label…, a text, and the members of a group" | pass |
| T-05 | unit "fitView: … a point and flat lines give no NaN", "nothing to fit … give null"; smoke "nav: with nothing drawn the button is off…", "map: with nothing drawn it says so…" | pass |
| T-06 | unit "a small drawing is not blown up past 100 %"; smoke "nav: a small drawing is shown at 100 %…" | pass |
| T-07 | unit "a drawing too big for 10 %…"; smoke "nav: a drawing too big for 10 % is centred at 10 % with a message" | pass |
| T-08 | smoke "nav: the zoom label follows", "map: after the zoom button, the wheel and the hand the frame is still the view…" | pass |
| T-09 | unit "a click on the map puts that place in the middle…"; smoke "map: a click outside the frame…" | pass |
| T-10 | unit "dragging the frame moves the view by the drag over the scale at the press…"; smoke the two "map: while the frame is held…", "map: dragged outside the map…" | pass |
| T-11 | unit "the map shows the drawing and the view together…"; smoke "map: far from the drawing…" | pass |
| T-12 | smoke "map: a cancelled drag leaves nothing behind; the next click works" (a `pointercancel` sent to the map during a drag) | pass |
| T-13 | smoke "map: a thing made, moved and deleted changes the map each time, and 全体を表示 takes it in" | pass — "show / hide" is not tested: the app has no hidden elements |
| T-14 | smoke "map: after the window is resized a click lands…; a narrow window has no map", "map: at a device pixel ratio of 1.5…" | pass — the ratio is 1.5, not 2: it is made by the page's zoom factor, and at 2 the test window (1280 px) would be under the 760 px at which the map is not shown |
| T-15 | smoke "map: closed it draws nothing; opened again it shows the drawing as it now is; both are kept" | pass |
| T-16 | smoke "nav: elements, selection, undo and the unsaved mark are as they were", "nav: undo after it undoes the last change of the drawing, not the view", "map: clicks and drags on the map changed no element…" | pass |
| T-17 | unit "the map: scene to map and back…", "screen to scene to screen round-trips with negative places" | pass |
| T-18 | unit the `null` cases of fitView, viewBox, mapTransform (NaN, Infinity, inverted, zero sizes) | pass — nothing is logged (the app has no log); the view is left as it was |
| T-19 | smoke "map: with a drawing tool chosen, clicks and drags on the map draw and select nothing" | pass |
| T-20 | smoke "nav: the button takes the focus and Enter presses it", "nav: Shift+1 shows the whole drawing…", "nav: Shift+1 while a text is typed is the text's" | pass |

Timing (spec 7.2; headless Electron on this machine, the view moved every frame for 60 frames, everything in sight; `timing.json`): 100 elements 16.6 ms a frame with the map closed and 16.6 open; 1,000 elements 16.7 / 16.6; 5,000 elements 63.6 / 64.1. The map adds nothing that can be measured; at 5,000 the canvas itself is what is slow, as before this branch. One 全体を表示 takes 3 / 9 / 38 ms.

## Rulings
- The one camera is `state.view`; every function of core/navigation.ts takes a `View` and gives one back, and navigator.ts sets it the way zooming does (`updateUi`, `scheduleAutosave`, `requestDraw`). So the view after 全体を表示 or a move on the map is saved with the drawing like any other view, and never marks it unsaved or adds an undo step.
- The whole drawing's box for 全体を表示 is the PNG export's (labels and arrowheads measured); the map's is `unionDrawnBounds` (no text measured), kept while the elements' list is the same one — the map is redrawn on every frame of a pan, a fit is one press.
- "All in sight" for the import's own fit means inside the visible part of the window (the part left of the open library), toolbar or not: a diagram that only runs under the toolbar is left alone, as the owner's wording ("画面に収まらないときだけ") says.
- The map shows the drawing's box and the view's together, so when the view is all of the drawing and more (after a fit), zooming changes the map's scale and its shapes are drawn again; when the view is inside the drawing only the frame is. Both are checked.
- While the frame is held, the map's transform is the one at the press: the shapes and the frame are drawn with it, the frame may go outside the map (cut at its edge), and on release, `pointercancel`, `lostpointercapture` or a window resize the map is worked out again.
- A click on the room round the map (its padding) does nothing; a press on the frame that does not move is no click (the view stays).
- The frame is drawn at least 6 px wide and high, and can be taken hold of 3 px outside it.
- The map's button and island sit at the bottom right, moved left by the library's width while it is open (the same CSS variable the toast uses); under 760 px of window width neither is shown (the toolbar's own narrow layout starts there).
- The 10 % message is a toast like the app's others; the button is `disabled` for an empty drawing (so it is skipped by Tab then).
- `editor.navigatorInfo()` (through `__konaiDebug.navigator()`) tells the tests what the map last showed and how often it drew; nothing else reads it.
- Names and pictures are our own: 「全体を表示」, 「ミニマップ」, two line icons drawn for this (corners round a small box; a sheet with a small frame).

## Final review
- Final review: self-review (no subagent tool: the task forbids helpers). A review by the author is weaker than a fresh reviewer's.
- Found by looking at the first sample pictures, not by a test: a line of an old frame stayed at the bottom of the map. The off-screen canvas for the shapes kept a canvas's default height (150 px) because its size was only set when the map's own changed, so the last 10 rows were never painted again. Fixed (each canvas is sized on its own). The smoke check "map: a click on the room round the map does nothing" and the pictures were made after the fix; no check looks at those rows' pixels.
- Smoke REDs that were faults of the checks, fixed in the checks: (1) the scene for T-01 still held the box of the step before, far away, so the drawing did not fit at 10 %; (2) the far diamond of T-13 made the drawing too tall for 10 %; (3) "redraws the frame, not the shapes" zoomed a view that held the whole drawing, where the map's scale rightly changes; (4) after the T-12 scene changed, its "next click" was inside the frame (a press there is a drag, not a click).

## Deferred minors
- minor (deferred): at 5,000 elements a frame of the canvas takes about 64 ms with everything in sight — the canvas's own redraw, the same with the map closed; not part of this work.
- minor (deferred): T-14 was run at a device pixel ratio of 1.5 (page zoom), not on a real 2× screen.
- minor (deferred): the map cannot be moved or resized, has no keyboard way to move the view, and is not shown in a window narrower than 760 px.
- minor (deferred): the map draws a turned shape as the box round it, and a label or a fill reaching outside its shape is not on the map.
- minor (deferred): the import's own fit is in the Mermaid window only; the panel's 自動 layout and operations coming from an agent do not move the view.
- minor (deferred): no animation of the view; no "show the selection".
