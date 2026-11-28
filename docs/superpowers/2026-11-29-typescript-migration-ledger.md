# SDD ledger — plan: docs/superpowers/plans/2026-11-29-typescript-migration.md
Setup: Ruling: branch feat/typescript in the main checkout; no pause for plan review (owner: run to goal; commits/merges/pushes at own judgment) — cost if wrong: none.
Pre-flight: T1→T2 core types.ts (DrawElement union etc.) consumed by renderer — consistent. T2→T3 KonaiApi shared by preload — consistent. T1 build.mjs extended in T2/T3 — consistent.
Setup: Ruling: tasks are implemented by one fresh subagent each (sequential), the controller verifies each with typecheck/test/smoke and keeps the ledger — the rewrite touches ~2,900 lines and would exhaust the controller's context inline; the plan and spec are unchanged — cost if wrong: more tokens than inline.
Task 1: Ruling (implementer): createElement no longer accepts 'image' (images go through createImageElement); element type always the one passed in — no caller relied on either — cost if wrong: none at run time.
Task 1: Ruling (implementer): FileEntry.mimeType and TextElement.fontFamily typed as string, not literal unions — loaders still validate at run time — cost if wrong: weaker compile-time checks on those two fields.
Task 1: Ruling (implementer): tsconfig adds verbatimModuleSyntax, skipLibCheck, types:["node"], ES2023 — needed for Node type stripping and findLastIndex — cost if wrong: none.
Task 1: NOTE(types): placePasted on an empty list now throws an explicit TypeError instead of failing on box.x — unreachable, readClipboard never returns an empty list.
Task 1: as/! count — core 1 as (history JSON snapshot), tests 9 as + 7 !.
Task 1: open: npm test does not run typecheck first (spec wants it) — to settle in Task 4; npm run dist is broken until Task 3 (out/ not in build.files).
Task 1: complete (commits a6a2945..ce24297, tests: sh -c 'npm run typecheck && npm test' → # duration_ms 311.168475)
Task 2: Ruling (implementer): second tsconfig (tsconfig.renderer.json, module Preserve / Bundler) for src/*.ts — under NodeNext rough.js's CJS default export types as { default } — cost if wrong: none; spec allowed split configs.
Task 2: Ruling (implementer): rough.js imported as the package 'roughjs' (esbuild bundles the same file); API types in src/konai-api.ts (plan said .d.ts) — cost if wrong: none.
Task 2: Ruling (implementer): tests/cursors.test.ts and tooltip.test.ts read src/app.ts instead of src/app.js as text — the file was renamed — cost if wrong: none.
Task 2: NOTE(types): getContext('2d') null (main canvas, export canvas, OffscreenCanvas) now throws a TypeError slightly earlier/with another message than before; clipboardData null on script-made copy/cut events still throws at the same point.
Task 2: as/! count — 2 as (style keys in keysOf, $() element helper), 0 !.
Task 2: complete (commits ce24297..c3f69ef, tests: sh -c 'npm run typecheck && npm test' → # duration_ms 482.637308)
Task 3: Ruling (implementer): dialog calls wrapped to pass the window only when one exists (Electron types forbid null; Electron treats null the same) — cost if wrong: none.
Task 3: Ruling (implementer): the 'no .ts sources' rule folded into the existing exclusion check so check-package stays at 10 checks; it ignores node_modules (roughjs ships .d.ts) — cost if wrong: none.
Task 3: Ruling (implementer): check-package runs the build before comparing, so a stale out/ cannot match a stale package — cost if wrong: none.
Task 3: NOTE(types): main's IMAGE_TYPES[ext] is a plain-object lookup; an extension like 'constructor' would map to a function — only reachable if the dialog returns such a file despite its filter; behaviour unchanged.
Task 3: as/! count — 0 in src/main; preload relies on Electron's Promise<any> from ipcRenderer.invoke to satisfy KonaiApi (Electron's own typing, not ours).
Task 3: complete (commits c3f69ef..481633a, tests: sh -c 'npm run typecheck && npm test && npm run check-package' → ok   owner's user data untouched)
Task 4: Ruling (implementer): architecture.md also brought up to date beyond the plan's list (image import no longer 'planned', element types incl. image, file format v2, new IPC channels) — those statements were false — cost if wrong: none.
Task 4: complete (commits 481633a..a550a67, tests: npm test → # duration_ms 274.664397)
Final review: no Critical or Important findings; old vs new logic compared file by file (serialized key order, cleanElement, clipboard, history, IPC checks, dialogs, close/flush, handler order) — unchanged.
Final: minor (deferred): Node < 22.18 is not enforced (engines only warns); npm test then fails on every file with ERR_UNKNOWN_FILE_EXTENSION — add engine-strict or a version check
Final: minor (deferred): a new optional element field compiles without a matching cleanElement change and would be dropped on load — make fields required or add a parse test per field
Final: minor (deferred): no golden-file round-trip test pinning the saved .konai byte layout
Final: minor (deferred): IPC channels are plain strings; KonaiApi is not tied to main's handler return types (Electron's invoke returns Promise<any>)
Final: minor (deferred): root tsconfig includes DOM lib for src/core, so DOM use in core would typecheck
Final: minor (deferred): build.mjs has no sourcemap/target and does not clean out/, so a renamed entry leaves a stale file that gets packaged
Final: minor (deferred): check-package's rough.js check exercises node_modules/roughjs, not the copy bundled in out/app.js
