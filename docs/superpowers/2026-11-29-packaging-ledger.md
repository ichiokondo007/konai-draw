# SDD ledger — plan: docs/superpowers/plans/2026-11-29-packaging.md
Setup: Ruling: branch feat/packaging in the main checkout, no worktree; no pause for plan review (owner asked to run to the goal) — cost if wrong: owner reviews the plan after the fact.
Pre-flight: T1→T2 npm run dist / check-package and artifact file names — T2 takes names from T1's real build output.
Task 1: Ruling: 'owner's user data untouched' compares only the app's own files (autosave.konai, prefs.json, autosave-images/) instead of the whole ~/.config/konai-draw tree — Chromium cache files there change whenever the owner runs the app, which would make the check fail for reasons unrelated to the package — cost if wrong: a stray write to Chromium's own cache files would go unnoticed.
Task 1: Ruling: added desktopName konai-draw.desktop and linux.syncDesktopName — electron-builder warned that without it GNOME may not tie the running window to the app icon; the owner runs Fedora GNOME — cost if wrong: none.
Task 1: Ruling: 6 moderate npm audit findings (minimatch, via electron-builder) left alone — dev/build-time only; `npm audit --omit=dev` reports 0 for what ships — cost if wrong: a build-machine-only exposure.
Task 1: Ruling: the font-loading check was not separately seen failing (its RED was the missing dist/); proving it would need a deliberately broken package build — cost if wrong: a check that cannot fail would pass a package without fonts.
Task 1: complete (commits 04f20f5..43f0edd, tests: sh -c 'npm test && npm run smoke && npm run check-package' → ok   owner's user data untouched)
Task 2: Ruling: Windows file names in README ('konai-draw Setup 0.1.0.exe', 'konai-draw 0.1.0.exe') are electron-builder's defaults, not seen from a real build — Windows cannot be built here — cost if wrong: the owner sees slightly different names.
Task 2: complete (commits 43f0edd..ebd8f69, tests: npm test → # duration_ms 467.297156)
Final: fixed a stale dist/ passed every check — check 'package is built from the current sources' RED (appended to src/style.css → 'dist が古いです') → GREEN after restoring, suite 108/108, smoke 116/116, check-package 10/10
Final: fixed the spec's 'rough.js が描けること' was not checked (dropped in the plan) — check 'rough.js draws from the package' with a blank-canvas control that must say no, GREEN
Final: fixed README Windows steps missed Git for Windows, the PowerShell execution-policy block on npm, and the symlink error — re-graded Minor→Important: the owner's next step is a fresh Windows build that would stop at npm — doc-only, no test
Final: minor (deferred): the 30 s guard is cleared before waiting for the app to exit; an app ignoring SIGTERM would hang the check
Final: minor (deferred): the timeout path exits without deleting the temp folder or running the owner-data check
Final: minor (deferred): Page.reload race can evaluate mid-reload (flaky FAIL, never a false pass)
Final: minor (deferred): check-package needs Node 22 (global WebSocket) while README says Node 20+
Final: minor (deferred): owner snapshot ignores autosave.konai.tmp
Final: Ruling: CSP violations are assumed to reach Log.entryAdded on Electron 45 — not proven without a broken build — cost if wrong: a CSP block in the package would show only as a failed font/draw check, not as a console error.
