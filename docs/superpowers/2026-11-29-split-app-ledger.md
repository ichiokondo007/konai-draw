# SDD ledger — plan: docs/superpowers/plans/2026-11-29-split-app.md
Setup: Ruling: branch refactor/split-app in the main checkout; each task implemented by a fresh subagent and verified here (same arrangement as the TypeScript migration); owner approved running through to push — cost if wrong: none.
Pre-flight: T1 and T2 share nothing but docs/architecture.md (T1 adds one line, T2 rewrites the module table) — T2 keeps T1's line.
Task 1: break-it verified by implementer — swapping appState/files in serialize fails both sample tests; adding note?: string to TextElement fails typecheck at fullElements (3 errors). Both reverted.
Task 1: Ruling (implementer): tests/fixtures/.gitattributes marks *.konai -text so a Windows checkout cannot convert line endings and break the byte-for-byte test — cost if wrong: none.
Task 1: Ruling (implementer): the sample is written exactly as serialize returns it (no trailing newline) and compared raw — cost if wrong: none.
Task 1: complete (commits 6ae04e1..3b1016b, tests: npm test → # duration_ms 1457.704464)
Task 2: Ruling (implementer): keyboard's window 'blur' handler split into installKeyboardBlur, installed after tooltips, so the listener order on window 'blur' matches the original; listener order recorded old vs new per target/event/phase in headless Electron — identical; single-handler elements now register earlier (no visible effect) — cost if wrong: none.
Task 2: Ruling (implementer): close-time 'clear autosave timer then write' became one call editor.flushAutosave(); the textarea variable renamed editor.textArea; installTooltips takes no argument — cost if wrong: none.
Task 2: Ruling (implementer): unregistered cross-module entries throw 'not installed' rather than silently doing nothing — cost if wrong: an install-order mistake crashes at start (caught by smoke) instead of failing silently.
Task 2: complete (commits 3b1016b..1556d61, tests: sh -c 'npm test && npm run check-package' → ok   owner's user data untouched)
Final review: no Critical or Important findings; listener order, state ownership, start-up/close order, stub reachability and the safety nets checked against the old app.ts.
Final: minor (deferred): fullElements() is a hand-written list; a new element type (connector, group) would not be covered — add a test that its types equal ElementType's values
Final: minor (deferred): editorImports test scans only the top of src/editor/ and needs a space after import/export
Final: minor (deferred): architecture.md diagram lacks the app → core edge
Final: minor (deferred): architecture.md header names the branch refactor/split-app, stale after merge
