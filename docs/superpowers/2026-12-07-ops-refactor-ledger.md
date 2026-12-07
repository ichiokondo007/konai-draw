# Ledger — plan: docs/superpowers/plans/2026-12-07-ops-refactor.md
Task 1: complete — src/core/ops.ts: applyOps (create/update/move/delete/duplicate/connect/label/reorder, all or nothing, refs, read-back check) and describeScene; tests/ops.test.ts RED→GREEN.
Task 2: complete — editor.applyOps (refused mid-gesture or on a stale revision; one undo step), state.revision (commit/undo/redo/load); delete, duplicate and reorder go through it; 6 smoke checks (ops:).
Task 3: complete — render.ts split into src/render/{shared,text,blur,overlay}.ts; render.ts re-exports; pure move (sorted line diff shows only imports/exports/comments).
Task 4: complete (scaled down) — scripts/smoke.cjs → scripts/smoke/{main,draw,restore}.cjs. Ruling: restore stays one file — its sections share variables from the start of the step (list, v, order, get…); splitting it further means rewriting the checks, not moving them. Dialog stubs became stub.X.
Docs: README, architecture (3.2 table, 5.3, new 5.13, tests).
Final review: 0 Critical, 2 Important.
Final: fixed a ref named as an existing id hid that element (delete hit the new one); '__proto__' ref dropped — refs in a Map, a ref may not be an element's id — unit test RED→GREEN.
Final: fixed big lists froze the window (500 connects on 3000 shapes: 243 s) — id index rebuilt per changed list, Map for the read-back, ≤10000 ids per op and new elements per list — now 0.2 s; unit test RED→GREEN.
Final: fixed (minor) text/note not re-measured after a font/size/width update; a line moved alone snapped back (now lets go, as arrow keys); moves past ±100000 refused — unit tests RED→GREEN.
Final: fixed (minor) delete/duplicate/reorder take the selection after finishing a text being typed; a refused op warns in the console.
Final: minor (noted in architecture): refitText rewrites history without bumping revision.
Verification: typecheck clean, npm test 451/451, smoke 615/615.
