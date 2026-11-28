# SDD ledger — plan: docs/superpowers/plans/2026-11-28-context-menu.md
Setup: Ruling: work on branch feat/context-menu in this worktree (salp), created from main 92dc7a2 — the task named that branch; main untouched — cost if wrong: none.
Setup: Ruling: no pause for plan review before executing — the coordinator said to go from design through plan, TDD and tests and stop before merge — cost if wrong: the owner reviews the plan after the fact.
Setup: Ruling: native execution, no subagents — the worker rules forbid helper agents; the final review is a self-review — cost if wrong: weaker review than a fresh reviewer.
Setup: Ruling: copy/cut/paste always go through the page's copy/cut/paste events; menu items ask main for webContents.copy()/cut()/paste() — this Electron's main-process clipboard is a different async API without readImage; spike showed the events fire for both keys and webContents calls in headless — cost if wrong: menu paste needs another route.
Pre-flight: T1→T2 STYLE_SECTIONS/order fns/makeClipboard/readClipboard/placePasted/pickStyle/applyStyleTo — consistent.
Pre-flight: T2→T3 copySelected/cutSelected/pasteAt/reorder/copyStyle/pasteStyle/selectAll/canPaste/state.copiedStyle — consistent.
Task 1: complete (commits 4b408b9..909f733, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Task 2: Ruling: the new smoke block sits at the end of the restore step after a New, not in the draw step — keeps the draw step's element counts and the restore checks intact — cost if wrong: none.
Task 2: Ruling: shapes for the checks start at x≥400 — the style panel covers x≤218 and swallowed the first drag — cost if wrong: none.
Task 2: Ruling: RED was confirmed by running the new smoke against the previous app.js: clipboard and stacking checks FAIL, style checks unreached (crash); 'typing keeps its own copy and paste' is a regression guard that passes before and after — cost if wrong: style-paste checks were never seen failing.
Task 2: Ruling: Ctrl+↑/↓ ends a run of arrow nudges first — otherwise the nudge and the restack would share one undo step — cost if wrong: none.
Task 2: complete (commits 909f733..4e09b87, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Task 3: Ruling: the menu opens from the canvas contextmenu event, not from pointerdown with button 2 — contextmenu is where each OS raises it (press on Linux/macOS, release on Windows) — cost if wrong: none.
Task 3: Ruling: while open, the menu takes keys in a window capture listener (stopPropagation) instead of app.js checking isOpen() — one place, and no canvas key leaks through — cost if wrong: none.
Task 3: Ruling: select all in the empty-canvas menu is disabled when the drawing is empty — nothing to select — cost if wrong: none.
Task 3: fixed canRaise said yes when everything was selected — unit 'nothing can move when everything is picked' RED→GREEN, smoke 'right-click inside a selection keeps it' RED→GREEN.
Task 3: complete (commits 4e09b87..a48bac0, tests: sh -c 'npm test && npm run smoke' → ok   no console errors)
Final review: self-review (no subagent tool — worker rules forbid helper agents)
Final: fixed copying a picture's style carried its hidden default colours onto shapes — unit 'style is taken only from what the source type shows' RED→GREEN, suite 75/75, smoke 79/79
Final: Ruling: spec wording for style copy narrowed to "what the source type's style panel shows" — the old wording let hidden fields of a picture overwrite colours — cost if wrong: none.
Final: minor (deferred): Ctrl+C / Ctrl+V pressed while the right-click menu is open still copy/paste (the menu blocks other keys)
Final: minor (deferred): the menu opens after an async clipboard check, so it can appear a moment after a very quick Escape or drag
Final: minor (deferred): Ctrl+V uses the mouse point recorded at the last move; zooming with the wheel without moving shifts it
Final: minor (deferred): a press outside the open menu on a toolbar or panel button still clicks that button (only canvas presses are swallowed)
Final: minor (deferred): smoke checks 'typing keeps its own copy and paste' guards behaviour that already worked, so it was not seen failing
Merge: main d3856d4 (in-page tooltips and cross cursor) merged in; only conflict was the import block in src/app.js, both kept — npm test 84/84, smoke 83 ok, PROBLEMS []
Follow-up (fix/context-menu-minors): the five deferred minors, each RED→GREEN in the smoke test:
Follow-up: fixed Ctrl+C / Ctrl+V while the menu is open — the menu now holds back every Ctrl/Meta shortcut — smoke 'Ctrl+V does nothing while the menu is open'
Follow-up: fixed a late menu after a quick Escape / press / wheel — every key, press and wheel cancels a menu still checking the clipboard — smoke 'a cancelled right-click opens no late menu'
Follow-up: fixed Ctrl+V landing off the mouse after a pan or zoom — the mouse is kept in screen pixels and converted at paste time — smoke 'Ctrl+V after the view moved lands under the mouse'
Follow-up: fixed a press outside the menu still clicking a toolbar or panel button — the click that ends the closing press is swallowed — smoke 'closing press on a toolbar button does not press it' and 'the next press on the button works again'
Follow-up: the old guard 'typing keeps its own copy and paste' still passed with the typing guard removed (the clipboard only ever held typed text); added 'Ctrl+V while typing pastes text, not shapes', which copies a shape first and was seen failing with the guard removed — npm test 84/84, smoke 89 ok, PROBLEMS []
